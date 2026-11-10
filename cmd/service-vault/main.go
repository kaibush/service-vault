package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"golang.org/x/term"

	"service-vault/internal/config"
	"service-vault/internal/runner"
	vaultserver "service-vault/internal/server"
	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "runner" {
		if err := runner.Run(); err != nil {
			slog.Error("Codex 执行器停止", "error", err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		if err := healthcheck(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	syscall.Umask(0o077)

	cfg, err := config.Load()
	if err != nil {
		slog.Error("配置无效", "error", err)
		os.Exit(1)
	}
	if err := os.MkdirAll(cfg.DataDir, 0o700); err != nil {
		slog.Error("无法创建数据目录", "error", err)
		os.Exit(1)
	}
	if err := os.Chmod(cfg.DataDir, 0o700); err != nil {
		slog.Error("无法保护数据目录", "error", err)
		os.Exit(1)
	}
	if len(os.Args) > 1 && os.Args[1] == "reset-password" {
		if err := resetPassword(cfg); err != nil {
			slog.Error("重置登录密码失败", "error", err)
			os.Exit(1)
		}
		return
	}

	app, err := vaultserver.New(cfg)
	if err != nil {
		slog.Error("Service Vault 启动失败", "error", err)
		os.Exit(1)
	}
	defer app.Close()

	httpServer := &http.Server{
		Addr:              cfg.Address,
		Handler:           app.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       75 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	stopContext, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go func() {
		<-stopContext.Done()
		shutdownContext, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdownContext); err != nil {
			slog.Error("HTTP 服务未能正常关闭", "error", err)
		}
	}()

	slog.Info("Service Vault 已启动", "address", cfg.Address, "database", filepath.Join(cfg.DataDir, "vault.db"))
	if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("HTTP 服务异常退出", "error", err)
		os.Exit(1)
	}
}

func resetPassword(cfg config.Config) error {
	if !term.IsTerminal(int(os.Stdin.Fd())) {
		return errors.New("reset-password 必须在交互式终端中执行")
	}
	fmt.Fprint(os.Stderr, "输入新的登录密码：")
	first, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Fprintln(os.Stderr)
	if err != nil {
		return err
	}
	fmt.Fprint(os.Stderr, "再次输入新的登录密码：")
	second, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Fprintln(os.Stderr)
	if err != nil {
		return err
	}
	if string(first) != string(second) {
		return errors.New("两次输入的密码不一致")
	}
	hash, err := vaultcrypto.HashPassword(string(first))
	for index := range first {
		first[index] = 0
	}
	for index := range second {
		second[index] = 0
	}
	if err != nil {
		return err
	}
	database, err := store.Open(filepath.Join(cfg.DataDir, "vault.db"))
	if err != nil {
		return err
	}
	defer database.Close()
	username := "admin"
	if len(os.Args) > 2 {
		username = os.Args[2]
	}
	user, err := database.UserByUsername(context.Background(), username)
	if err != nil {
		return fmt.Errorf("用户不存在：%s，请指定 reset-password <用户名>", username)
	}
	user.PasswordHash = hash
	user.Disabled = false
	if _, err = database.UpdateUser(context.Background(), user); err != nil {
		return err
	}
	fmt.Fprintln(os.Stderr, "登录密码已重置，此用户的旧会话已经退出。")
	return nil
}

func healthcheck() error {
	url := os.Getenv("VAULT_HEALTH_URL")
	if url == "" {
		url = "http://127.0.0.1:8088/api/healthz"
	}
	client := &http.Client{Timeout: 3 * time.Second}
	response, err := client.Get(url)
	if err != nil {
		return fmt.Errorf("healthcheck request failed: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("healthcheck returned %s", response.Status)
	}
	return nil
}

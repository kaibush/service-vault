// Package runner bridges the vault container to the host Codex CLI over a
// private Unix socket. Project processes never run inside the public HTTP server.
package runner

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type Request struct {
	Directory string `json:"directory"`
	Prompt    string `json:"prompt"`
	ThreadID  string `json:"threadId"`
	Model     string `json:"model"`
	BaseURL   string `json:"baseUrl"`
	APIKey    string `json:"apiKey"`
	Sandbox   string `json:"sandbox"`
}
type Bridge struct {
	Binary string
	Roots  []string
	slots  chan struct{}
}

func New(binary string, roots []string) *Bridge {
	return &Bridge{Binary: binary, Roots: roots, slots: make(chan struct{}, 2)}
}
func (b *Bridge) directory(path string) (string, error) {
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		return "", errors.New("项目目录不存在")
	}
	real, err = filepath.Abs(real)
	if err != nil {
		return "", err
	}
	for _, root := range b.Roots {
		allowed, e := filepath.EvalSymlinks(root)
		if e != nil {
			continue
		}
		rel, e := filepath.Rel(allowed, real)
		if e == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
			info, e := os.Stat(real)
			if e == nil && info.IsDir() {
				return real, nil
			}
		}
	}
	return "", errors.New("目录不在执行器允许的项目根目录中")
}
func (b *Bridge) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		_, err := exec.LookPath(b.Binary)
		writeJSON(w, 200, map[string]any{"available": err == nil, "roots": b.Roots, "engine": "codex"})
	})
	mux.HandleFunc("GET /directories", func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Query().Get("path")
		if path == "" {
			writeJSON(w, 200, map[string]any{"roots": b.Roots, "path": "", "directories": []string{}})
			return
		}
		real, err := b.directory(path)
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		entries, err := os.ReadDir(real)
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": "无法读取目录"})
			return
		}
		dirs := []string{}
		for _, entry := range entries {
			if strings.HasPrefix(entry.Name(), ".") {
				continue
			}
			p, e := b.directory(filepath.Join(real, entry.Name()))
			if e == nil {
				dirs = append(dirs, p)
			}
			if len(dirs) >= 500 {
				break
			}
		}
		writeJSON(w, 200, map[string]any{"roots": b.Roots, "path": real, "directories": dirs})
	})
	mux.HandleFunc("POST /run", b.run)
	return mux
}
func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

var threadPattern = regexp.MustCompile(`^[a-zA-Z0-9-]{1,100}$`)

func (b *Bridge) run(w http.ResponseWriter, r *http.Request) {
	var input Request
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || strings.TrimSpace(input.Prompt) == "" {
		writeJSON(w, 400, map[string]string{"error": "任务内容无效"})
		return
	}
	directory, err := b.directory(input.Directory)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	if input.ThreadID != "" && !threadPattern.MatchString(input.ThreadID) {
		writeJSON(w, 400, map[string]string{"error": "会话标识无效"})
		return
	}
	if input.Sandbox != "read-only" && input.Sandbox != "workspace-write" {
		writeJSON(w, 400, map[string]string{"error": "执行权限无效"})
		return
	}
	select {
	case b.slots <- struct{}{}:
		defer func() { <-b.slots }()
	default:
		writeJSON(w, 429, map[string]string{"error": "执行器正在处理其他任务，请稍后重试"})
		return
	}
	// Directory selection has already been explicitly authorized and checked
	// against the allowed roots. Also support projects without a Git repository.
	args := []string{"exec", "--json", "--cd", directory, "--sandbox", input.Sandbox, "--skip-git-repo-check", "-c", `approval_policy="never"`, "-c", `shell_environment_policy.exclude=["SV_PROVIDER_API_KEY","OPENAI_API_KEY","CODEX_API_KEY"]`}
	if input.Model != "" {
		args = append(args, "--model", input.Model)
	}
	if input.BaseURL != "" {
		args = append(args, "-c", `model_provider="service_vault"`, "-c", `model_providers.service_vault.name="Service Vault"`, "-c", "model_providers.service_vault.base_url="+strconv.Quote(input.BaseURL), "-c", `model_providers.service_vault.wire_api="responses"`, "-c", `model_providers.service_vault.env_key="SV_PROVIDER_API_KEY"`)
	}
	if input.ThreadID != "" {
		args = append(args, "resume", input.ThreadID)
	}
	args = append(args, "-")
	ctx, cancel := context.WithTimeout(r.Context(), 45*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, b.Binary, args...)
	cmd.Dir = directory
	cmd.Stdin = strings.NewReader(input.Prompt)
	for _, key := range []string{"PATH", "HOME", "USER", "LANG", "TMPDIR", "CODEX_HOME"} {
		if val, ok := os.LookupEnv(key); ok {
			cmd.Env = append(cmd.Env, key+"="+val)
		}
	}
	if input.APIKey != "" {
		cmd.Env = append(cmd.Env, "SV_PROVIDER_API_KEY="+input.APIKey)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return nil
		}
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
	cmd.WaitDelay = 3 * time.Second
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": "无法创建执行管道"})
		return
	}
	// CLI stderr may include provider diagnostics. Keep it out of process logs;
	// structured errors arrive through the JSON event stream.
	cmd.Stderr = io.Discard
	if err = cmd.Start(); err != nil {
		writeJSON(w, 503, map[string]string{"error": "本机 Codex 无法启动，请检查执行器的 Codex 路径"})
		return
	}
	defer cancel()
	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(200)
	flush := func() {
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
	}
	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 65536), 4<<20)
	for scanner.Scan() {
		line := scanner.Text()
		if input.APIKey != "" {
			line = strings.ReplaceAll(line, input.APIKey, "[redacted]")
		}
		if !json.Valid([]byte(line)) {
			continue
		}
		if _, err = fmt.Fprintln(w, line); err != nil {
			cancel()
			break
		}
		flush()
	}
	scanErr := scanner.Err()
	if scanErr != nil {
		cancel()
	}
	err = cmd.Wait()
	event := map[string]any{"type": "runner.completed", "success": err == nil && scanErr == nil}
	if err != nil || scanErr != nil {
		event["message"] = "Codex 执行未完成，请查看任务中的错误信息后重试"
	}
	_ = json.NewEncoder(w).Encode(event)
	flush()
}
func Run() error {
	socket := os.Getenv("VAULT_RUNNER_SOCKET")
	if socket == "" {
		socket = "/opt/service-vault/runner/codex.sock"
	}
	binary := os.Getenv("VAULT_CODEX_BINARY")
	if binary == "" {
		binary = "codex"
	}
	roots := filepath.SplitList(os.Getenv("VAULT_PROJECT_ROOTS"))
	if len(roots) == 0 {
		roots = []string{"/root/project"}
	}
	if err := os.MkdirAll(filepath.Dir(socket), 0750); err != nil {
		return err
	}
	_ = os.Chown(filepath.Dir(socket), os.Getuid(), 65532)
	if conn, err := net.DialTimeout("unix", socket, time.Second); err == nil {
		conn.Close()
		return errors.New("执行器已在运行")
	}
	_ = os.Remove(socket)
	listener, err := net.Listen("unix", socket)
	if err != nil {
		return err
	}
	defer listener.Close()
	defer os.Remove(socket)
	if err = os.Chmod(socket, 0660); err != nil {
		return err
	}
	_ = os.Chown(socket, os.Getuid(), 65532)
	server := &http.Server{Handler: New(binary, roots).Handler(), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
	return server.Serve(listener)
}

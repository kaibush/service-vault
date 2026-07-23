package config

import (
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Address        string
	DataDir        string
	MasterKey      []byte
	SessionSecret  []byte
	SetupToken     string
	CookieSecure   bool
	SessionTTL     time.Duration
	MaxUploadBytes int64
}

func Load() (Config, error) {
	cfg := Config{
		Address:        env("VAULT_ADDRESS", ":8088"),
		DataDir:        env("VAULT_DATA_DIR", "/data"),
		SetupToken:     strings.TrimSpace(os.Getenv("VAULT_SETUP_TOKEN")),
		CookieSecure:   envBool("VAULT_COOKIE_SECURE", true),
		SessionTTL:     12 * time.Hour,
		MaxUploadBytes: int64(envInt("VAULT_MAX_UPLOAD_MB", 8)) * 1024 * 1024,
	}

	master, err := decodeSecret("VAULT_MASTER_KEY_HEX", 32)
	if err != nil {
		return Config{}, err
	}
	cfg.MasterKey = master

	sessionSecret, err := decodeSecret("VAULT_SESSION_SECRET_HEX", 32)
	if err != nil {
		return Config{}, err
	}
	cfg.SessionSecret = sessionSecret

	if len(cfg.SetupToken) < 24 {
		return Config{}, errors.New("VAULT_SETUP_TOKEN must contain at least 24 characters")
	}
	if cfg.MaxUploadBytes < 1024*1024 || cfg.MaxUploadBytes > 25*1024*1024 {
		return Config{}, errors.New("VAULT_MAX_UPLOAD_MB must be between 1 and 25")
	}
	absDataDir, err := filepath.Abs(cfg.DataDir)
	if err != nil {
		return Config{}, fmt.Errorf("resolve VAULT_DATA_DIR: %w", err)
	}
	cfg.DataDir = absDataDir
	return cfg, nil
}

func env(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}

func envBool(name string, fallback bool) bool {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		return fallback
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		return fallback
	}
	return parsed
}

func envInt(name string, fallback int) int {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return fallback
	}
	return parsed
}

func decodeSecret(name string, expectedBytes int) ([]byte, error) {
	value := strings.TrimSpace(os.Getenv(name))
	decoded, err := hex.DecodeString(value)
	if err != nil || len(decoded) != expectedBytes {
		return nil, fmt.Errorf("%s must be exactly %d random bytes encoded as hexadecimal", name, expectedBytes)
	}
	return decoded, nil
}

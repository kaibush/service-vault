package server

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"service-vault/internal/config"
	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
	"service-vault/internal/webui"
)

const (
	sessionCookieName = "service_vault_session"
	sessionContextKey = "vault_session"
	hashContextKey    = "vault_session_hash"
)

type loginAttempt struct {
	failedAt []time.Time
}

type Server struct {
	cfg          config.Config
	store        *store.Store
	cipher       *vaultcrypto.Cipher
	files        *vaultcrypto.FileStore
	router       *gin.Engine
	spaFiles     fs.FS
	indexHTML    []byte
	assetHandler http.Handler
	attemptMu    sync.Mutex
	attempts     map[string]loginAttempt
	workMu       sync.Mutex
	workWG       sync.WaitGroup
	workRuns     map[string]context.CancelFunc
	workProjects map[string]string
}

func New(cfg config.Config) (*Server, error) {
	database, err := store.Open(filepath.Join(cfg.DataDir, "vault.db"))
	if err != nil {
		return nil, err
	}
	if err = database.InitWorkspace(); err != nil {
		database.Close()
		return nil, err
	}
	cipher, err := vaultcrypto.NewCipher(cfg.MasterKey)
	if err != nil {
		database.Close()
		return nil, err
	}
	files, err := vaultcrypto.NewFileStore(filepath.Join(cfg.DataDir, "screenshots"), cipher)
	if err != nil {
		database.Close()
		return nil, err
	}
	spaFiles, err := webui.Files()
	if err != nil {
		database.Close()
		return nil, fmt.Errorf("load embedded frontend: %w", err)
	}
	indexHTML, err := fs.ReadFile(spaFiles, "index.html")
	if err != nil {
		database.Close()
		return nil, fmt.Errorf("load frontend index: %w", err)
	}

	server := &Server{
		cfg:          cfg,
		store:        database,
		cipher:       cipher,
		files:        files,
		spaFiles:     spaFiles,
		indexHTML:    indexHTML,
		assetHandler: http.FileServer(http.FS(spaFiles)),
		attempts:     make(map[string]loginAttempt),
		workRuns:     make(map[string]context.CancelFunc),
		workProjects: make(map[string]string),
	}
	if err = server.initProjectAccountTables(context.Background()); err != nil {
		database.Close()
		return nil, fmt.Errorf("initialize project account tables: %w", err)
	}
	if err = server.recoverWorkspace(); err != nil {
		database.Close()
		return nil, err
	}
	server.router = server.routes()
	return server, nil
}

func (s *Server) Close() error {
	s.workMu.Lock()
	for _, cancel := range s.workRuns {
		cancel()
	}
	s.workMu.Unlock()
	s.workWG.Wait()
	return s.store.Close()
}

func (s *Server) Handler() http.Handler {
	return s.router
}

func (s *Server) routes() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	router.MaxMultipartMemory = 1 << 20
	if err := router.SetTrustedProxies([]string{"127.0.0.1", "::1", "172.16.0.0/12"}); err != nil {
		slog.Warn("无法设置可信反向代理", "error", err)
	}
	router.Use(s.recoveryMiddleware(), s.loggingMiddleware(), securityHeaders())

	api := router.Group("/api")
	api.GET("/healthz", s.health)
	api.GET("/auth/status", s.authStatus)
	api.POST("/setup", s.requirePreAuthCSRF(), s.setup)
	api.POST("/login", s.requirePreAuthCSRF(), s.login)

	private := api.Group("")
	private.Use(s.requireAuthentication(), s.requireSessionCSRF(), s.requireUserPermissions())
	private.GET("/users", s.listUsers)
	private.POST("/users", s.saveUser)
	private.PUT("/users/:id", s.saveUser)
	private.DELETE("/users/:id", s.deleteUser)
	private.POST("/logout", s.logout)
	private.GET("/services", s.listServices)
	private.POST("/services", s.createService)
	private.GET("/services/:id", s.getService)
	private.PUT("/services/:id", s.updateService)
	private.DELETE("/services/:id", s.deleteService)
	private.POST("/services/:id/favorite", s.setFavorite)
	private.POST("/services/:id/credentials", s.credentials)
	private.POST("/services/:id/screenshots", s.uploadScreenshot)
	private.GET("/screenshots/:id/content", s.screenshotContent)
	private.DELETE("/screenshots/:id", s.deleteScreenshot)
	private.POST("/security/password", s.changePassword)
	private.GET("/posts", s.listPosts)
	private.POST("/posts", s.createPost)
	private.GET("/posts/:id", s.getPost)
	private.PUT("/posts/:id", s.updatePost)
	private.DELETE("/posts/:id", s.deletePost)
	private.GET("/settings/storage", s.getStorageSettings)
	private.PUT("/settings/storage", s.updateStorageSettings)
	private.POST("/settings/storage/test", s.testStorageConnection)
	private.POST("/uploads/images", s.uploadNoteImage)
	private.POST("/uploads/attachments", s.uploadNoteImage)
	private.GET("/projects", s.listProjects)
	private.POST("/projects", s.saveProject)
	private.PUT("/projects/:id", s.saveProject)
	private.DELETE("/projects/:id", s.deleteProject)
	private.GET("/accounts", s.listAccounts)
	private.POST("/accounts", s.saveAccount)
	private.PUT("/accounts/:id", s.saveAccount)
	private.DELETE("/accounts/:id", s.deleteAccount)
	private.POST("/accounts/:id/reveal", s.revealAccount)
	private.POST("/accounts/import", s.importAccounts)
	private.GET("/account-tables", s.listAccountTables)
	private.POST("/account-tables", s.saveAccountTable)
	private.PUT("/account-tables/:id", s.saveAccountTable)
	private.DELETE("/account-tables/:id", s.deleteAccountTable)
	private.GET("/account-tables/:id/rows", s.listAccountRows)
	private.POST("/account-tables/:id/rows", s.saveAccountRow)
	private.PATCH("/account-tables/:id/rows/:rowId", s.saveAccountRow)
	private.DELETE("/account-tables/:id/rows/:rowId", s.deleteAccountRow)
	private.POST("/account-tables/:id/rows/:rowId/reveal", s.revealAccountCell)
	private.GET("/providers", s.listProviders)
	private.POST("/providers", s.saveProvider)
	private.PUT("/providers/:id", s.saveProvider)
	private.DELETE("/providers/:id", s.deleteProvider)
	private.POST("/providers/:id/test", s.testProvider)
	private.GET("/workbench/runner", s.runnerInfo)
	private.GET("/workbench/directories", s.runnerInfo)
	private.GET("/workbench/sessions", s.listWorkSessions)
	private.POST("/workbench/sessions", s.createWorkSession)
	private.GET("/workbench/sessions/:id", s.getWorkSession)
	private.DELETE("/workbench/sessions/:id", s.deleteWorkSession)
	private.POST("/workbench/sessions/:id/messages", s.sendWorkMessage)
	private.POST("/workbench/sessions/:id/cancel", s.cancelWorkSession)

	router.NoRoute(s.serveSPA)
	return router
}

func (s *Server) health(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), time.Second)
	defer cancel()
	if err := s.store.Ping(ctx); err != nil {
		writeError(c, http.StatusServiceUnavailable, "数据库暂不可用")
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func (s *Server) serveSPA(c *gin.Context) {
	if strings.HasPrefix(c.Request.URL.Path, "/api/") || c.Request.Method != http.MethodGet {
		writeError(c, http.StatusNotFound, "接口不存在")
		return
	}
	path := strings.TrimPrefix(c.Request.URL.Path, "/")
	if path != "" {
		if info, err := fs.Stat(s.spaFiles, path); err == nil && !info.IsDir() {
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
			s.assetHandler.ServeHTTP(c.Writer, c.Request)
			return
		}
	}
	c.Header("Content-Type", "text/html; charset=utf-8")
	c.Header("Cache-Control", "no-cache")
	c.Data(http.StatusOK, "text/html; charset=utf-8", s.indexHTML)
}

func securityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Content-Security-Policy", "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' https://visora.lvyrix.com; connect-src 'self' https://visora.lvyrix.com; font-src 'self'; manifest-src 'self'")
		c.Header("Referrer-Policy", "no-referrer")
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
		c.Header("Cross-Origin-Opener-Policy", "same-origin")
		c.Header("Cross-Origin-Resource-Policy", "same-origin")
		c.Header("Cache-Control", "no-store")
		if c.Request.TLS != nil || strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "https") {
			c.Header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		c.Next()
	}
}

func (s *Server) loggingMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		started := time.Now()
		c.Next()
		slog.Info("HTTP 请求", "method", c.Request.Method, "path", c.FullPath(), "status", c.Writer.Status(), "duration_ms", time.Since(started).Milliseconds())
	}
}

func (s *Server) recoveryMiddleware() gin.HandlerFunc {
	return gin.CustomRecovery(func(c *gin.Context, recovered any) {
		slog.Error("HTTP 处理发生异常", "error", fmt.Sprint(recovered))
		writeError(c, http.StatusInternalServerError, "服务器内部错误")
	})
}

func (s *Server) makePreAuthCSRF() (string, error) {
	random, err := vaultcrypto.RandomToken(24)
	if err != nil {
		return "", err
	}
	mac := hmac.New(sha256.New, s.cfg.SessionSecret)
	mac.Write([]byte("preauth:" + random))
	signature := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return random + "." + signature, nil
}

func (s *Server) validPreAuthCSRF(token string) bool {
	random, signature, ok := strings.Cut(token, ".")
	if !ok || random == "" || signature == "" {
		return false
	}
	mac := hmac.New(sha256.New, s.cfg.SessionSecret)
	mac.Write([]byte("preauth:" + random))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(signature), []byte(expected))
}

func (s *Server) requirePreAuthCSRF() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !s.validPreAuthCSRF(c.GetHeader("X-CSRF-Token")) {
			writeError(c, http.StatusForbidden, "CSRF 校验失败，请刷新页面重试")
			c.Abort()
			return
		}
		c.Next()
	}
}

func (s *Server) loadSession(c *gin.Context) (store.Session, []byte, bool) {
	token, err := c.Cookie(sessionCookieName)
	if err != nil || token == "" {
		return store.Session{}, nil, false
	}
	hash := vaultcrypto.TokenKey(token)
	session, err := s.store.GetSession(c.Request.Context(), hash[:])
	if err != nil {
		s.clearSessionCookie(c)
		return store.Session{}, nil, false
	}
	if session.ExpiresAt <= time.Now().Unix() {
		_ = s.store.DeleteSession(c.Request.Context(), hash[:])
		s.clearSessionCookie(c)
		return store.Session{}, nil, false
	}
	return session, hash[:], true
}

func (s *Server) requireAuthentication() gin.HandlerFunc {
	return func(c *gin.Context) {
		session, hash, ok := s.loadSession(c)
		if !ok {
			writeError(c, http.StatusUnauthorized, "登录已失效，请重新登录")
			c.Abort()
			return
		}
		c.Set(sessionContextKey, session)
		c.Set(hashContextKey, hash)
		c.Next()
	}
}

func (s *Server) requireSessionCSRF() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodGet || c.Request.Method == http.MethodHead || c.Request.Method == http.MethodOptions {
			c.Next()
			return
		}
		session := c.MustGet(sessionContextKey).(store.Session)
		if !vaultcrypto.ConstantTimeEqual(session.CSRFToken, c.GetHeader("X-CSRF-Token")) {
			writeError(c, http.StatusForbidden, "CSRF 校验失败，请刷新页面重试")
			c.Abort()
			return
		}
		c.Next()
	}
}

func (s *Server) createSession(c *gin.Context, user store.User) (string, error) {
	token, err := vaultcrypto.RandomToken(32)
	if err != nil {
		return "", err
	}
	csrf, err := vaultcrypto.RandomToken(32)
	if err != nil {
		return "", err
	}
	hash := vaultcrypto.TokenKey(token)
	expires := time.Now().Add(s.cfg.SessionTTL)
	if err := s.store.CreateSession(c.Request.Context(), store.Session{
		TokenHash: hash[:], CSRFToken: csrf, AuthVersion: user.AuthVersion, UserID: user.ID, ExpiresAt: expires.Unix(),
	}); err != nil {
		return "", err
	}
	http.SetCookie(c.Writer, &http.Cookie{
		Name: sessionCookieName, Value: token, Path: "/", MaxAge: int(s.cfg.SessionTTL.Seconds()),
		Expires: expires, HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteStrictMode,
	})
	return csrf, nil
}

func (s *Server) clearSessionCookie(c *gin.Context) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name: sessionCookieName, Value: "", Path: "/", MaxAge: -1,
		Expires: time.Unix(1, 0), HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteStrictMode,
	})
}

func readJSON(c *gin.Context, target any) error {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2*1024*1024)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("请求正文只能包含一个 JSON 对象")
	}
	return nil
}

func writeError(c *gin.Context, status int, message string) {
	c.AbortWithStatusJSON(status, gin.H{"error": message})
}

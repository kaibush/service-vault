package server

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
)

type setupRequest struct {
	SetupToken      string `json:"setupToken"`
	Password        string `json:"password"`
	ConfirmPassword string `json:"confirmPassword"`
}

type loginRequest struct {
	Password string `json:"password"`
}

type changePasswordRequest struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
	ConfirmPassword string `json:"confirmPassword"`
}

func (s *Server) authStatus(c *gin.Context) {
	setupComplete, err := s.store.SetupComplete(c.Request.Context())
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取初始化状态")
		return
	}
	_ = s.store.PruneSessions(c.Request.Context(), time.Now().Unix())

	csrf, err := s.makePreAuthCSRF()
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法创建安全令牌")
		return
	}
	authenticated := false
	serviceCount := 0
	if setupComplete {
		if session, _, ok := s.loadSession(c); ok {
			authenticated = true
			csrf = session.CSRFToken
			serviceCount, _ = s.store.ServiceCount(c.Request.Context())
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"setupRequired": !setupComplete,
		"authenticated": authenticated,
		"csrfToken":     csrf,
		"serviceCount":  serviceCount,
	})
}

func (s *Server) setup(c *gin.Context) {
	complete, err := s.store.SetupComplete(c.Request.Context())
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取初始化状态")
		return
	}
	if complete {
		writeError(c, http.StatusConflict, "系统已经初始化")
		return
	}
	var request setupRequest
	if err := readJSON(c, &request); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	if !vaultcrypto.ConstantTimeEqual(strings.TrimSpace(request.SetupToken), s.cfg.SetupToken) {
		writeError(c, http.StatusForbidden, "初始化令牌不正确")
		return
	}
	if request.Password != request.ConfirmPassword {
		writeError(c, http.StatusBadRequest, "两次输入的密码不一致")
		return
	}
	hash, err := vaultcrypto.HashPassword(request.Password)
	if err != nil {
		writeError(c, http.StatusBadRequest, err.Error())
		return
	}
	version, err := s.store.SetAdminPassword(c.Request.Context(), hash)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "初始化失败")
		return
	}
	_ = s.store.DeleteAllSessions(c.Request.Context())
	csrf, err := s.createSession(c, version)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "初始化完成，但无法创建登录会话，请重新登录")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"authenticated": true, "csrfToken": csrf})
}

func (s *Server) login(c *gin.Context) {
	complete, err := s.store.SetupComplete(c.Request.Context())
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取初始化状态")
		return
	}
	if !complete {
		writeError(c, http.StatusConflict, "请先完成首次初始化")
		return
	}
	key := c.ClientIP()
	if !s.loginAllowed(key) {
		writeError(c, http.StatusTooManyRequests, "登录失败次数过多，请 15 分钟后再试")
		return
	}
	var request loginRequest
	if err := readJSON(c, &request); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	hash, err := s.store.AdminPasswordHash(c.Request.Context())
	if err != nil || !vaultcrypto.CheckPassword(hash, request.Password) {
		s.recordLoginFailure(key)
		writeError(c, http.StatusUnauthorized, "密码不正确")
		return
	}
	s.clearLoginFailures(key)
	version, err := s.store.AuthVersion(c.Request.Context())
	if err != nil || version == 0 {
		writeError(c, http.StatusInternalServerError, "无法创建登录会话")
		return
	}
	csrf, err := s.createSession(c, version)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法创建登录会话")
		return
	}
	c.JSON(http.StatusOK, gin.H{"authenticated": true, "csrfToken": csrf})
}

func (s *Server) logout(c *gin.Context) {
	hash := c.MustGet(hashContextKey).([]byte)
	_ = s.store.DeleteSession(c.Request.Context(), hash)
	s.clearSessionCookie(c)
	csrf, err := s.makePreAuthCSRF()
	if err != nil {
		csrf = ""
	}
	c.JSON(http.StatusOK, gin.H{"authenticated": false, "csrfToken": csrf})
}

func (s *Server) changePassword(c *gin.Context) {
	var request changePasswordRequest
	if err := readJSON(c, &request); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	if request.NewPassword != request.ConfirmPassword {
		writeError(c, http.StatusBadRequest, "两次输入的新密码不一致")
		return
	}
	currentHash, err := s.store.AdminPasswordHash(c.Request.Context())
	if err != nil || !vaultcrypto.CheckPassword(currentHash, request.CurrentPassword) {
		writeError(c, http.StatusUnauthorized, "当前密码不正确")
		return
	}
	if request.CurrentPassword == request.NewPassword {
		writeError(c, http.StatusBadRequest, "新密码不能与当前密码相同")
		return
	}
	newHash, err := vaultcrypto.HashPassword(request.NewPassword)
	if err != nil {
		writeError(c, http.StatusBadRequest, err.Error())
		return
	}
	version, err := s.store.SetAdminPassword(c.Request.Context(), newHash)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "修改密码失败")
		return
	}
	if err := s.store.DeleteAllSessions(c.Request.Context()); err != nil {
		writeError(c, http.StatusInternalServerError, "密码已修改，请重新登录")
		return
	}
	csrf, err := s.createSession(c, version)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "密码已修改，请重新登录")
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "密码已修改，其他登录会话已退出", "csrfToken": csrf})
}

func (s *Server) loginAllowed(key string) bool {
	cutoff := time.Now().Add(-15 * time.Minute)
	s.attemptMu.Lock()
	defer s.attemptMu.Unlock()
	state := s.attempts[key]
	state.failedAt = recentFailures(state.failedAt, cutoff)
	if len(state.failedAt) == 0 {
		delete(s.attempts, key)
	} else {
		s.attempts[key] = state
	}
	return len(state.failedAt) < 6
}

func (s *Server) recordLoginFailure(key string) {
	now := time.Now()
	cutoff := now.Add(-15 * time.Minute)
	s.attemptMu.Lock()
	defer s.attemptMu.Unlock()
	state := s.attempts[key]
	state.failedAt = append(recentFailures(state.failedAt, cutoff), now)
	s.attempts[key] = state
}

func (s *Server) clearLoginFailures(key string) {
	s.attemptMu.Lock()
	delete(s.attempts, key)
	s.attemptMu.Unlock()
}

func recentFailures(values []time.Time, cutoff time.Time) []time.Time {
	index := 0
	for index < len(values) && values[index].Before(cutoff) {
		index++
	}
	return values[index:]
}

func isNotFound(err error) bool {
	return errors.Is(err, store.ErrNotFound)
}

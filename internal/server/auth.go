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

var dummyPasswordHash, _ = vaultcrypto.HashPassword("service-vault-login-placeholder")

type setupRequest struct {
	Username        string `json:"username"`
	DisplayName     string `json:"displayName"`
	SetupToken      string `json:"setupToken"`
	Password        string `json:"password"`
	ConfirmPassword string `json:"confirmPassword"`
}

type loginRequest struct {
	Username string `json:"username"`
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
	var user *store.User
	authenticated := false
	serviceCount := 0
	if setupComplete {
		if session, _, ok := s.loadSession(c); ok {
			authenticated = true
			user = &session.User
			csrf = session.CSRFToken
			serviceCount, _ = s.store.ServiceCount(c.Request.Context())
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"setupRequired": !setupComplete,
		"authenticated": authenticated,
		"csrfToken":     csrf,
		"serviceCount":  serviceCount,
		"user":          user,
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
	user := store.User{Username: strings.TrimSpace(request.Username), DisplayName: strings.TrimSpace(request.DisplayName), Role: "admin"}
	if user.DisplayName == "" {
		user.DisplayName = user.Username
	}
	if err := validateUser(user); err != nil {
		writeError(c, 400, err.Error())
		return
	}
	hash, err := vaultcrypto.HashPassword(request.Password)
	if err != nil {
		writeError(c, http.StatusBadRequest, err.Error())
		return
	}
	user.PasswordHash = hash
	user, err = s.store.CreateUser(c.Request.Context(), user, true)
	if userError(c, err) {
		return
	}
	_ = s.store.RecordLogin(c.Request.Context(), user.ID)
	user.LastLoginAt = time.Now().Unix()
	csrf, err := s.createSession(c, user)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "初始化完成，但无法创建登录会话，请重新登录")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"authenticated": true, "csrfToken": csrf, "user": user})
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
	user, err := s.store.UserByUsername(c.Request.Context(), request.Username)
	hash := user.PasswordHash
	if err != nil {
		hash = dummyPasswordHash
	}
	valid := vaultcrypto.CheckPassword(hash, request.Password)
	if err != nil || !valid || user.Disabled {
		s.recordLoginFailure(key)
		writeError(c, http.StatusUnauthorized, "用户名或密码不正确，或账号已停用")
		return
	}
	s.clearLoginFailures(key)
	_ = s.store.RecordLogin(c.Request.Context(), user.ID)
	user.LastLoginAt = time.Now().Unix()
	csrf, err := s.createSession(c, user)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法创建登录会话")
		return
	}
	c.JSON(http.StatusOK, gin.H{"authenticated": true, "csrfToken": csrf, "user": user})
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
	user, err := s.store.User(c.Request.Context(), currentUser(c).ID)
	if err != nil || !vaultcrypto.CheckPassword(user.PasswordHash, request.CurrentPassword) {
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
	user.PasswordHash = newHash
	user, err = s.store.UpdateUser(c.Request.Context(), user)
	if userError(c, err) {
		return
	}
	csrf, err := s.createSession(c, user)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "密码已修改，请重新登录")
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "密码已修改，此账号的其他登录会话已退出", "csrfToken": csrf})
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

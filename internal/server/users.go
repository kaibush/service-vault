package server

import (
	"errors"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
)

var usernamePattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._@-]{2,63}$`)

func validateUser(u store.User) error {
	if !usernamePattern.MatchString(u.Username) {
		return errors.New("用户名须为 3–64 位字母、数字、点、下划线、@ 或短横线，以字母或数字开头")
	}
	if utf8.RuneCountInString(u.DisplayName) > 80 {
		return errors.New("显示名称最多 80 字")
	}
	if u.Role != "admin" && u.Role != "member" {
		return errors.New("请选择管理员或成员角色")
	}
	return nil
}
func currentUser(c *gin.Context) store.User {
	return c.MustGet(sessionContextKey).(store.Session).User
}
func userError(c *gin.Context, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(c, 404, "用户不存在")
	case errors.Is(err, store.ErrUserExists), errors.Is(err, store.ErrLastAdmin), errors.Is(err, store.ErrSetupComplete), errors.Is(err, store.ErrUserChanged):
		writeError(c, 409, err.Error())
	default:
		writeError(c, 500, "无法保存用户信息")
	}
	return true
}
func (s *Server) requireUserPermissions() gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.FullPath()
		adminOnly := strings.HasPrefix(path, "/api/users") || strings.HasPrefix(path, "/api/providers") || strings.HasPrefix(path, "/api/workbench") || (strings.HasPrefix(path, "/api/settings/storage") && c.Request.Method != "GET")
		if adminOnly && currentUser(c).Role != "admin" {
			writeError(c, 403, "此操作仅限管理员")
			return
		}
		c.Next()
	}
}
func (s *Server) listUsers(c *gin.Context) {
	users, err := s.store.Users(c.Request.Context())
	if !userError(c, err) {
		c.JSON(200, gin.H{"users": users})
	}
}
func (s *Server) saveUser(c *gin.Context) {
	var input struct {
		Username    string `json:"username"`
		DisplayName string `json:"displayName"`
		Role        string `json:"role"`
		Disabled    bool   `json:"disabled"`
		Password    string `json:"password"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "用户信息格式不正确")
		return
	}
	u := store.User{}
	if id := c.Param("id"); id != "" {
		value, err := strconv.ParseInt(id, 10, 64)
		if err != nil {
			writeError(c, 400, "用户标识无效")
			return
		}
		u, err = s.store.User(c.Request.Context(), value)
		if userError(c, err) {
			return
		}
	}
	u.Username = strings.TrimSpace(input.Username)
	u.DisplayName = strings.TrimSpace(input.DisplayName)
	if u.DisplayName == "" {
		u.DisplayName = u.Username
	}
	u.Role = input.Role
	u.Disabled = input.Disabled
	if err := validateUser(u); err != nil {
		writeError(c, 400, err.Error())
		return
	}
	if u.ID == currentUser(c).ID && u.Disabled {
		writeError(c, 400, "不能停用当前登录用户")
		return
	}
	if u.ID == 0 || input.Password != "" {
		hash, err := vaultcrypto.HashPassword(input.Password)
		if err != nil {
			writeError(c, 400, err.Error())
			return
		}
		u.PasswordHash = hash
	}
	var err error
	status := 200
	if u.ID == 0 {
		u, err = s.store.CreateUser(c.Request.Context(), u, false)
		status = 201
	} else {
		u, err = s.store.UpdateUser(c.Request.Context(), u)
	}
	if userError(c, err) {
		return
	}
	result := gin.H{"user": u}
	if u.ID == currentUser(c).ID {
		csrf, e := s.createSession(c, u)
		if e != nil {
			writeError(c, 500, "用户已更新，请重新登录")
			return
		}
		result["csrfToken"] = csrf
	}
	c.JSON(status, result)
}
func (s *Server) deleteUser(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		writeError(c, 400, "用户标识无效")
		return
	}
	if id == currentUser(c).ID {
		writeError(c, 400, "不能删除当前登录用户")
		return
	}
	if !userError(c, s.store.DeleteUser(c.Request.Context(), id)) {
		c.Status(204)
	}
}

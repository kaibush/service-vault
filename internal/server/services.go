package server

import (
	"bytes"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"

	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
)

type serviceInput struct {
	Title         string  `json:"title"`
	URL           string  `json:"url"`
	Category      string  `json:"category"`
	Tags          string  `json:"tags"`
	Username      string  `json:"username"`
	Password      *string `json:"password"`
	ClearPassword bool    `json:"clearPassword"`
	Notes         string  `json:"notes"`
	Favorite      bool    `json:"favorite"`
}

type favoriteInput struct {
	Favorite bool `json:"favorite"`
}

type serviceDetail struct {
	Service     store.Service      `json:"service"`
	Username    string             `json:"username"`
	Notes       string             `json:"notes"`
	Screenshots []store.Screenshot `json:"screenshots"`
}

func (s *Server) listServices(c *gin.Context) {
	services, err := s.store.ListServices(c.Request.Context(), c.Query("q"), c.Query("category"))
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取服务列表")
		return
	}
	categories, err := s.store.Categories(c.Request.Context())
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取分类")
		return
	}
	c.JSON(http.StatusOK, gin.H{"services": services, "categories": categories})
}

func (s *Server) createService(c *gin.Context) {
	var input serviceInput
	if err := readJSON(c, &input); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	if message := validateServiceInput(&input); message != "" {
		writeError(c, http.StatusBadRequest, message)
		return
	}
	cryptoID, err := vaultcrypto.RandomHex(16)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法创建加密标识")
		return
	}
	password := ""
	if input.Password != nil {
		password = *input.Password
	}
	usernameEnc, passwordEnc, notesEnc, err := s.encryptServiceFields(cryptoID, input.Username, password, input.Notes)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法加密服务信息")
		return
	}
	service, err := s.store.CreateService(c.Request.Context(), store.Service{
		CryptoID: cryptoID, Title: input.Title, URL: input.URL, Category: input.Category,
		Tags: input.Tags, UsernameEnc: usernameEnc, PasswordEnc: passwordEnc,
		NotesEnc: notesEnc, Favorite: input.Favorite,
	})
	if err != nil {
		writeError(c, http.StatusInternalServerError, "创建服务失败")
		return
	}
	detail, err := s.buildServiceDetail(c, service)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "服务已创建，但读取详情失败")
		return
	}
	c.JSON(http.StatusCreated, detail)
}

func (s *Server) getService(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	service, err := s.store.GetService(c.Request.Context(), id)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "服务不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取服务")
		return
	}
	detail, err := s.buildServiceDetail(c, service)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法解密服务信息，请检查主密钥")
		return
	}
	c.JSON(http.StatusOK, detail)
}

func (s *Server) updateService(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	existing, err := s.store.GetService(c.Request.Context(), id)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "服务不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取服务")
		return
	}
	var input serviceInput
	if err := readJSON(c, &input); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	if message := validateServiceInput(&input); message != "" {
		writeError(c, http.StatusBadRequest, message)
		return
	}
	usernameEnc, err := s.cipher.Encrypt([]byte(input.Username), serviceAAD(existing.CryptoID, "username"))
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法加密账号")
		return
	}
	notesEnc, err := s.cipher.Encrypt([]byte(input.Notes), serviceAAD(existing.CryptoID, "notes"))
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法加密备注")
		return
	}
	passwordEnc := existing.PasswordEnc
	if input.ClearPassword {
		passwordEnc, err = s.cipher.Encrypt(nil, serviceAAD(existing.CryptoID, "password"))
	} else if input.Password != nil && *input.Password != "" {
		passwordEnc, err = s.cipher.Encrypt([]byte(*input.Password), serviceAAD(existing.CryptoID, "password"))
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法加密密码")
		return
	}
	existing.Title = input.Title
	existing.URL = input.URL
	existing.Category = input.Category
	existing.Tags = input.Tags
	existing.UsernameEnc = usernameEnc
	existing.PasswordEnc = passwordEnc
	existing.NotesEnc = notesEnc
	existing.Favorite = input.Favorite
	updated, err := s.store.UpdateService(c.Request.Context(), existing)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "保存服务失败")
		return
	}
	detail, err := s.buildServiceDetail(c, updated)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "服务已保存，但读取详情失败")
		return
	}
	c.JSON(http.StatusOK, detail)
}

func (s *Server) deleteService(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	names, err := s.store.DeleteService(c.Request.Context(), id)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "服务不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "删除服务失败")
		return
	}
	for _, name := range names {
		if strings.HasPrefix(name, "https://") {
			continue
		}
		if err := s.files.Delete(name); err != nil {
			slog.Warn("删除服务后遗留了截图文件", "stored_name", name, "error", err)
		}
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) setFavorite(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var input favoriteInput
	if err := readJSON(c, &input); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	service, err := s.store.SetFavorite(c.Request.Context(), id, input.Favorite)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "服务不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "更新收藏状态失败")
		return
	}
	c.JSON(http.StatusOK, service)
}

func (s *Server) credentials(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	service, err := s.store.GetService(c.Request.Context(), id)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "服务不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取服务")
		return
	}
	username, err := s.cipher.Decrypt(service.UsernameEnc, serviceAAD(service.CryptoID, "username"))
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法解密账号，请检查主密钥")
		return
	}
	password, err := s.cipher.Decrypt(service.PasswordEnc, serviceAAD(service.CryptoID, "password"))
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法解密密码，请检查主密钥")
		return
	}
	c.JSON(http.StatusOK, gin.H{"username": string(username), "password": string(password)})
}

func (s *Server) uploadScreenshot(c *gin.Context) {
	serviceID, ok := parseID(c, "id")
	if !ok {
		return
	}
	if _, err := s.store.GetService(c.Request.Context(), serviceID); isNotFound(err) {
		writeError(c, http.StatusNotFound, "服务不存在")
		return
	} else if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取服务")
		return
	}
	if cfg, err := s.loadStorageSettings(c.Request.Context()); err == nil && cfg.Enabled {
		attachment, ok := s.uploadR2Attachment(c)
		if !ok {
			return
		}
		attachment.ServiceID = serviceID
		saved, err := s.store.AddScreenshot(c.Request.Context(), attachment)
		if err != nil {
			writeError(c, 500, "附件已上传，但关联服务失败")
			return
		}
		c.JSON(http.StatusCreated, saved)
		return
	}
	count, err := s.store.ScreenshotCount(c.Request.Context(), serviceID)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取截图数量")
		return
	}
	if count >= 10 {
		writeError(c, http.StatusConflict, "每个服务最多保存 10 张截图")
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, s.cfg.MaxUploadBytes+1024*1024)
	header, err := c.FormFile("file")
	if err != nil {
		writeError(c, http.StatusBadRequest, "请选择一张截图")
		return
	}
	if header.Size > s.cfg.MaxUploadBytes {
		writeError(c, http.StatusRequestEntityTooLarge, "截图超过允许的大小")
		return
	}
	file, err := header.Open()
	if err != nil {
		writeError(c, http.StatusBadRequest, "无法读取截图")
		return
	}
	defer file.Close()
	content, err := io.ReadAll(io.LimitReader(file, s.cfg.MaxUploadBytes+1))
	if err != nil {
		writeError(c, http.StatusBadRequest, "无法读取截图")
		return
	}
	if int64(len(content)) > s.cfg.MaxUploadBytes {
		writeError(c, http.StatusRequestEntityTooLarge, "截图超过允许的大小")
		return
	}
	mimeType, ok := imageMIME(content)
	if !ok {
		writeError(c, http.StatusBadRequest, "只允许 PNG、JPEG、GIF 或 WebP 图片")
		return
	}
	storedName, err := s.files.NewName()
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法创建截图标识")
		return
	}
	if err := s.files.Write(storedName, content); err != nil {
		writeError(c, http.StatusInternalServerError, "无法加密保存截图")
		return
	}
	screenshot, err := s.store.AddScreenshot(c.Request.Context(), store.Screenshot{
		ServiceID: serviceID, StoredName: storedName, OriginalName: safeOriginalName(header.Filename),
		MimeType: mimeType, Size: int64(len(content)),
	})
	if err != nil {
		_ = s.files.Delete(storedName)
		writeError(c, http.StatusInternalServerError, "无法保存截图信息")
		return
	}
	c.JSON(http.StatusCreated, screenshot)
}

func (s *Server) screenshotContent(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	screenshot, err := s.store.GetScreenshot(c.Request.Context(), id)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "截图不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取截图")
		return
	}
	if strings.HasPrefix(screenshot.StoredName, "https://") {
		c.Redirect(http.StatusFound, screenshot.StoredName)
		return
	}
	content, err := s.files.Read(screenshot.StoredName)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法解密截图，请检查主密钥")
		return
	}
	disposition := mime.FormatMediaType("inline", map[string]string{"filename": screenshot.OriginalName})
	c.Header("Content-Disposition", disposition)
	c.Header("Cache-Control", "private, no-store")
	c.Data(http.StatusOK, screenshot.MimeType, content)
}

func (s *Server) deleteScreenshot(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	screenshot, err := s.store.GetScreenshot(c.Request.Context(), id)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "截图不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取截图")
		return
	}
	if !strings.HasPrefix(screenshot.StoredName, "https://") {
		if err := s.files.Delete(screenshot.StoredName); err != nil {
			writeError(c, http.StatusInternalServerError, "无法删除加密截图文件")
			return
		}
	}
	if _, err := s.store.DeleteScreenshot(c.Request.Context(), id); err != nil {
		writeError(c, http.StatusInternalServerError, "无法删除截图信息")
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) buildServiceDetail(c *gin.Context, service store.Service) (serviceDetail, error) {
	username, err := s.cipher.Decrypt(service.UsernameEnc, serviceAAD(service.CryptoID, "username"))
	if err != nil {
		return serviceDetail{}, err
	}
	notes, err := s.cipher.Decrypt(service.NotesEnc, serviceAAD(service.CryptoID, "notes"))
	if err != nil {
		return serviceDetail{}, err
	}
	screenshots, err := s.store.ScreenshotsForService(c.Request.Context(), service.ID)
	if err != nil {
		return serviceDetail{}, err
	}
	if screenshots == nil {
		screenshots = []store.Screenshot{}
	}
	return serviceDetail{Service: service, Username: string(username), Notes: string(notes), Screenshots: screenshots}, nil
}

func (s *Server) encryptServiceFields(cryptoID, username, password, notes string) ([]byte, []byte, []byte, error) {
	usernameEnc, err := s.cipher.Encrypt([]byte(username), serviceAAD(cryptoID, "username"))
	if err != nil {
		return nil, nil, nil, err
	}
	passwordEnc, err := s.cipher.Encrypt([]byte(password), serviceAAD(cryptoID, "password"))
	if err != nil {
		return nil, nil, nil, err
	}
	notesEnc, err := s.cipher.Encrypt([]byte(notes), serviceAAD(cryptoID, "notes"))
	if err != nil {
		return nil, nil, nil, err
	}
	return usernameEnc, passwordEnc, notesEnc, nil
}

func serviceAAD(cryptoID, field string) string {
	return "service:" + cryptoID + ":" + field
}

func validateServiceInput(input *serviceInput) string {
	input.Title = strings.TrimSpace(input.Title)
	input.URL = strings.TrimSpace(input.URL)
	input.Category = strings.TrimSpace(input.Category)
	input.Tags = strings.TrimSpace(input.Tags)
	input.Username = strings.TrimSpace(input.Username)
	if input.Title == "" {
		return "服务名称不能为空"
	}
	if utf8.RuneCountInString(input.Title) > 120 {
		return "服务名称最多 120 个字符"
	}
	if len(input.URL) > 2048 {
		return "网址最多 2048 个字节"
	}
	if input.URL != "" {
		parsed, err := url.Parse(input.URL)
		if err != nil || (!strings.EqualFold(parsed.Scheme, "http") && !strings.EqualFold(parsed.Scheme, "https")) || parsed.Host == "" {
			return "网址必须是完整的 http:// 或 https:// 地址"
		}
		if parsed.User != nil {
			return "网址不能包含明文账号密码，请使用独立的账号和密码字段"
		}
	}
	if utf8.RuneCountInString(input.Category) > 80 {
		return "分类最多 80 个字符"
	}
	if utf8.RuneCountInString(input.Tags) > 500 {
		return "标签最多 500 个字符"
	}
	if len(input.Username) > 4096 {
		return "账号内容过长"
	}
	if input.Password != nil && len(*input.Password) > 16384 {
		return "密码内容过长"
	}
	if len(input.Notes) > 256*1024 {
		return "详细备注最多 256 KiB"
	}
	return ""
}

func parseID(c *gin.Context, name string) (int64, bool) {
	id, err := strconv.ParseInt(c.Param(name), 10, 64)
	if err != nil || id <= 0 {
		writeError(c, http.StatusBadRequest, "记录编号不正确")
		return 0, false
	}
	return id, true
}

func imageMIME(content []byte) (string, bool) {
	switch {
	case len(content) >= 8 && bytes.Equal(content[:8], []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}):
		return "image/png", true
	case len(content) >= 3 && content[0] == 0xff && content[1] == 0xd8 && content[2] == 0xff:
		return "image/jpeg", true
	case len(content) >= 6 && (bytes.Equal(content[:6], []byte("GIF87a")) || bytes.Equal(content[:6], []byte("GIF89a"))):
		return "image/gif", true
	case len(content) >= 12 && bytes.Equal(content[:4], []byte("RIFF")) && bytes.Equal(content[8:12], []byte("WEBP")):
		return "image/webp", true
	default:
		return "", false
	}
}

func safeOriginalName(value string) string {
	value = strings.ReplaceAll(value, `\`, "/")
	value = filepath.Base(value)
	value = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, value)
	value = strings.TrimSpace(value)
	if value == "" || value == "." {
		value = "screenshot"
	}
	runes := []rune(value)
	if len(runes) > 160 {
		value = string(runes[:160])
	}
	return value
}

package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/aws/signer/v4"
	"github.com/gin-gonic/gin"

	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
)

const storageSettingKey = "r2_storage"

type storageSettings struct {
	Enabled         bool   `json:"enabled"`
	AccountID       string `json:"accountId"`
	Endpoint        string `json:"endpoint"`
	Bucket          string `json:"bucket"`
	AccessKeyID     string `json:"accessKeyId"`
	SecretAccessKey string `json:"secretAccessKey"`
	PublicURL       string `json:"publicUrl"`
	Prefix          string `json:"prefix"`
}

func (s *Server) loadStorageSettings(ctx context.Context) (storageSettings, error) {
	data, err := s.store.GetSetting(ctx, storageSettingKey)
	if isNotFound(err) {
		cfg := storageSettings{
			AccountID: os.Getenv("VAULT_R2_ACCOUNT_ID"), Endpoint: os.Getenv("VAULT_R2_ENDPOINT"),
			Bucket: os.Getenv("VAULT_R2_BUCKET"), AccessKeyID: os.Getenv("VAULT_R2_ACCESS_KEY_ID"),
			SecretAccessKey: os.Getenv("VAULT_R2_SECRET_ACCESS_KEY"), PublicURL: os.Getenv("VAULT_R2_PUBLIC_URL"),
			Prefix: "service-vault",
		}
		cfg.Enabled = cfg.Bucket != ""
		return cfg, nil
	}
	if err != nil {
		return storageSettings{}, err
	}
	plain, err := s.cipher.Decrypt(data, "settings:"+storageSettingKey)
	if err != nil {
		return storageSettings{}, err
	}
	var cfg storageSettings
	err = json.Unmarshal(plain, &cfg)
	return cfg, err
}

func (s *Server) storageResponse(cfg storageSettings) gin.H {
	return gin.H{
		"enabled": cfg.Enabled, "accountId": cfg.AccountID, "endpoint": cfg.Endpoint,
		"bucket": cfg.Bucket, "accessKeyId": "", "secretAccessKey": "", "publicUrl": cfg.PublicURL,
		"prefix": cfg.Prefix, "accessKeyConfigured": cfg.AccessKeyID != "", "secretConfigured": cfg.SecretAccessKey != "",
		"configured": cfg.Enabled && validateStorageSettings(&cfg) == nil, "maxUploadBytes": 0,
	}
}

func (s *Server) getStorageSettings(c *gin.Context) {
	cfg, err := s.loadStorageSettings(c.Request.Context())
	if err != nil {
		writeError(c, 500, "无法读取图床设置")
		return
	}
	c.JSON(200, s.storageResponse(cfg))
}

func (s *Server) readStorageSettings(c *gin.Context) (storageSettings, bool) {
	var cfg storageSettings
	if readJSON(c, &cfg) != nil {
		writeError(c, 400, "图床配置格式不正确")
		return cfg, false
	}
	previous, err := s.loadStorageSettings(c.Request.Context())
	if err != nil {
		writeError(c, 500, "无法读取已保存的图床设置")
		return cfg, false
	}
	if cfg.AccessKeyID == "" {
		cfg.AccessKeyID = previous.AccessKeyID
	}
	if cfg.SecretAccessKey == "" {
		cfg.SecretAccessKey = previous.SecretAccessKey
	}
	if cfg.Enabled {
		if err := validateStorageSettings(&cfg); err != nil {
			writeError(c, 400, err.Error())
			return cfg, false
		}
	}
	return cfg, true
}

func (s *Server) updateStorageSettings(c *gin.Context) {
	cfg, ok := s.readStorageSettings(c)
	if !ok {
		return
	}
	data, err := json.Marshal(cfg)
	if err == nil {
		data, err = s.cipher.Encrypt(data, "settings:"+storageSettingKey)
	}
	if err == nil {
		err = s.store.SetSetting(c.Request.Context(), storageSettingKey, data)
	}
	if err != nil {
		writeError(c, 500, "图床设置保存失败")
		return
	}
	c.JSON(200, s.storageResponse(cfg))
}

var accountPattern = regexp.MustCompile(`^[a-fA-F0-9]{32}$`)
var endpointPattern = regexp.MustCompile(`^https://[a-fA-F0-9]{32}(\.(eu|fedramp))?\.r2\.cloudflarestorage\.com$`)
var bucketPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$`)
var prefixPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*$`)

func validateStorageSettings(cfg *storageSettings) error {
	cfg.AccountID = strings.TrimSpace(cfg.AccountID)
	cfg.Endpoint = strings.TrimRight(strings.TrimSpace(cfg.Endpoint), "/")
	cfg.Bucket = strings.TrimSpace(cfg.Bucket)
	cfg.PublicURL = strings.TrimRight(strings.TrimSpace(cfg.PublicURL), "/")
	cfg.Prefix = strings.Trim(strings.TrimSpace(cfg.Prefix), "/")
	if cfg.Endpoint == "" && accountPattern.MatchString(cfg.AccountID) {
		cfg.Endpoint = "https://" + cfg.AccountID + ".r2.cloudflarestorage.com"
	}
	if !endpointPattern.MatchString(cfg.Endpoint) {
		return errors.New("请填写正确的 Cloudflare 账户 ID 或 R2 S3 Endpoint")
	}
	if !bucketPattern.MatchString(cfg.Bucket) {
		return errors.New("请填写正确的 R2 存储桶名称（3–63 位小写字母、数字、点或连字符）")
	}
	if cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" {
		return errors.New("请填写 R2 Access Key ID 和 Secret Access Key")
	}
	if len(cfg.AccessKeyID) > 256 || len(cfg.SecretAccessKey) > 256 {
		return errors.New("R2 密钥长度不正确")
	}
	u, err := url.Parse(cfg.PublicURL)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return errors.New("公开访问地址必须是 HTTPS 图床域名，不能包含账号、参数或片段")
	}
	if cfg.Prefix == "" {
		cfg.Prefix = "service-vault"
	}
	if len(cfg.Prefix) > 120 || !prefixPattern.MatchString(cfg.Prefix) {
		return errors.New("路径前缀仅支持字母、数字、连字符、下划线和斜杠")
	}
	return nil
}

func r2Request(ctx context.Context, cfg storageSettings, method, key string, data []byte, mimeType string) error {
	hash := fmt.Sprintf("%x", sha256.Sum256(data))
	return r2StreamRequest(ctx, cfg, method, key, bytes.NewReader(data), int64(len(data)), hash, mimeType, "inline")
}

func r2StreamRequest(ctx context.Context, cfg storageSettings, method, key string, body io.Reader, size int64, hash, mimeType, disposition string) error {
	endpoint := cfg.Endpoint + "/" + cfg.Bucket
	if key != "" {
		endpoint += "/" + key
	}
	request, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return errors.New("无法创建 R2 请求")
	}
	if mimeType != "" {
		request.Header.Set("Content-Type", mimeType)
		request.Header.Set("Content-Disposition", disposition)
		request.Header.Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	request.ContentLength = size
	request.Header.Set("X-Amz-Content-Sha256", hash)
	err = v4.NewSigner().SignHTTP(ctx, aws.Credentials{AccessKeyID: cfg.AccessKeyID, SecretAccessKey: cfg.SecretAccessKey}, request, hash, "s3", "auto", time.Now())
	if err != nil {
		return errors.New("R2 请求签名失败")
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(request)
	if err != nil {
		return errors.New("无法连接 R2，请检查 Endpoint 和网络")
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("R2 返回 %d，请检查存储桶名称和密钥权限", response.StatusCode)
	}
	return nil
}

func (s *Server) testStorageConnection(c *gin.Context) {
	cfg, ok := s.readStorageSettings(c)
	if !ok {
		return
	}
	if err := validateStorageSettings(&cfg); err != nil {
		writeError(c, 400, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()
	if err := r2Request(ctx, cfg, http.MethodHead, "", nil, ""); err != nil {
		writeError(c, 502, err.Error())
		return
	}
	c.JSON(200, gin.H{"message": "R2 存储桶连接成功。上传还需要对象写入权限。"})
}

func (s *Server) uploadNoteImage(c *gin.Context) {
	attachment, ok := s.uploadR2Attachment(c)
	if ok {
		c.JSON(201, gin.H{"url": attachment.StoredName, "name": attachment.OriginalName, "size": attachment.Size, "mimeType": attachment.MimeType})
	}
}

func (s *Server) uploadR2Attachment(c *gin.Context) (store.Screenshot, bool) {
	cfg, err := s.loadStorageSettings(c.Request.Context())
	if err != nil || !cfg.Enabled || validateStorageSettings(&cfg) != nil {
		writeError(c, 503, "请先在设置 → 图片存储中配置 Cloudflare R2 图床")
		return store.Screenshot{}, false
	}
	reader, err := c.Request.MultipartReader()
	if err != nil {
		writeError(c, 400, "请使用表单上传附件")
		return store.Screenshot{}, false
	}
	var original string
	temporary, err := os.CreateTemp(s.cfg.DataDir, ".r2-upload-*")
	if err != nil {
		writeError(c, 500, "无法创建附件上传缓存")
		return store.Screenshot{}, false
	}
	defer os.Remove(temporary.Name())
	defer temporary.Close()
	hash := sha256.New()
	var size int64
	for {
		part, partErr := reader.NextPart()
		if partErr == io.EOF {
			break
		}
		if partErr != nil {
			writeError(c, 400, "附件上传中断，请重试")
			return store.Screenshot{}, false
		}
		if part.FormName() != "file" || part.FileName() == "" {
			part.Close()
			continue
		}
		if original != "" {
			part.Close()
			writeError(c, 400, "每个上传请求请选择一个附件")
			return store.Screenshot{}, false
		}
		original = safeOriginalName(part.FileName())
		size, err = io.CopyBuffer(io.MultiWriter(temporary, hash), part, make([]byte, 64*1024))
		part.Close()
		if err != nil {
			writeError(c, 400, "附件上传中断，请重试")
			return store.Screenshot{}, false
		}
	}
	if original == "" {
		writeError(c, 400, "请选择需要上传的附件")
		return store.Screenshot{}, false
	}
	if _, err := temporary.Seek(0, io.SeekStart); err != nil {
		writeError(c, 500, "无法读取附件缓存")
		return store.Screenshot{}, false
	}
	prefix := make([]byte, 512)
	n, _ := temporary.Read(prefix)
	mimeType := http.DetectContentType(prefix[:n])
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": original})
	// Raster images can be embedded. Every other file remains a downloadable
	// attachment; there are no application-level type or size restrictions.
	if strings.HasPrefix(mimeType, "image/") && mimeType != "image/svg+xml" {
		disposition = "inline"
	} else {
		mimeType = "application/octet-stream"
	}
	if _, err := temporary.Seek(0, io.SeekStart); err != nil {
		writeError(c, 500, "无法读取附件缓存")
		return store.Screenshot{}, false
	}
	token, err := vaultcrypto.RandomToken(20)
	if err != nil {
		writeError(c, 500, "无法生成附件标识")
		return store.Screenshot{}, false
	}
	extension := strings.ToLower(filepath.Ext(original))
	if len(extension) > 32 || strings.ContainsAny(extension, " /\\?#%") {
		extension = ""
	}
	key := cfg.Prefix + "/attachments/" + time.Now().UTC().Format("2006/01") + "/" + token + extension
	if err := r2StreamRequest(c.Request.Context(), cfg, http.MethodPut, key, temporary, size, fmt.Sprintf("%x", hash.Sum(nil)), mimeType, disposition); err != nil {
		writeError(c, 502, err.Error())
		return store.Screenshot{}, false
	}
	return store.Screenshot{StoredName: cfg.PublicURL + "/" + key, OriginalName: original, Size: size, MimeType: mimeType}, true
}

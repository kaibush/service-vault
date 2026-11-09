package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"service-vault/internal/store"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func configuredR2(t *testing.T, e *testEnvironment) storageSettings {
	t.Helper()
	cfg := storageSettings{Enabled: true, AccountID: strings.Repeat("a", 32), Bucket: "vault-test", AccessKeyID: "test-r2-access-sentinel", SecretAccessKey: "test-r2-secret-sentinel", PublicURL: "https://files.example.com", Prefix: "test-vault"}
	r := e.jsonRequest(e.client, http.MethodPut, "/api/settings/storage", cfg, e.csrf)
	defer r.Body.Close()
	if r.StatusCode != 200 {
		t.Fatalf("save storage: %d %s", r.StatusCode, readBody(r.Body))
	}
	var result map[string]any
	decodeJSON(t, r.Body, &result)
	if result["configured"] != true || result["secretAccessKey"] != "" || result["accessKeyId"] != "" || result["maxUploadBytes"] != float64(0) {
		t.Fatalf("unexpected redaction or limits: %+v", result)
	}
	return cfg
}

func TestStorageSettingsEncryptedAndSecretsPreserved(t *testing.T) {
	e := newTestEnvironment(t, true)
	cfg := configuredR2(t, e)
	data, err := e.app.store.GetSetting(context.Background(), storageSettingKey)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(data, []byte(cfg.SecretAccessKey)) || bytes.Contains(data, []byte(cfg.AccessKeyID)) {
		t.Fatal("R2 credentials were stored in plaintext")
	}
	cfg.AccessKeyID, cfg.SecretAccessKey = "", ""
	cfg.Prefix = "updated-prefix"
	r := e.jsonRequest(e.client, http.MethodPut, "/api/settings/storage", cfg, e.csrf)
	defer r.Body.Close()
	if r.StatusCode != 200 {
		t.Fatalf("blank secret update: %d %s", r.StatusCode, readBody(r.Body))
	}
	loaded, err := e.app.loadStorageSettings(context.Background())
	if err != nil || loaded.SecretAccessKey != "test-r2-secret-sentinel" || loaded.AccessKeyID != "test-r2-access-sentinel" || loaded.Prefix != "updated-prefix" {
		t.Fatal("existing credentials were not preserved")
	}
	cfg.Endpoint = "https://unrelated.example.com"
	r2 := e.jsonRequest(e.client, http.MethodPut, "/api/settings/storage", cfg, e.csrf)
	defer r2.Body.Close()
	if r2.StatusCode != 400 {
		t.Fatalf("unrelated endpoint accepted: %d", r2.StatusCode)
	}
}

func uploadTestFile(t *testing.T, e *testEnvironment, path, filename string, data []byte, csrf string) *http.Response {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("file", filename)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	r, err := http.NewRequest(http.MethodPost, e.http.URL+path, &body)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Content-Type", writer.FormDataContentType())
	r.Header.Set("X-CSRF-Token", csrf)
	response, err := e.client.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	return response
}

func TestArbitraryR2AttachmentStreamingAndServiceAssociation(t *testing.T) {
	e := newTestEnvironment(t, true)
	configuredR2(t, e)
	original := http.DefaultTransport
	var uploaded int
	http.DefaultTransport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if !strings.HasSuffix(r.URL.Hostname(), ".r2.cloudflarestorage.com") {
			return original.RoundTrip(r)
		}
		if !strings.Contains(r.Header.Get("Authorization"), "/auto/s3/aws4_request") {
			t.Error("missing R2 AWS v4 signature")
		}
		if r.Method == http.MethodPut {
			if r.Header.Get("Content-Type") != "application/octet-stream" || !strings.HasPrefix(r.Header.Get("Content-Disposition"), "attachment") {
				t.Error("arbitrary files must be downloadable attachments")
			}
			hash := sha256.New()
			size, err := io.Copy(hash, r.Body)
			if err != nil || size != r.ContentLength || fmt.Sprintf("%x", hash.Sum(nil)) != r.Header.Get("X-Amz-Content-Sha256") {
				t.Error("streamed size/hash mismatch")
			}
			if size <= e.app.cfg.MaxUploadBytes {
				t.Error("test attachment must exceed the old limit")
			}
			uploaded++
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
	})
	t.Cleanup(func() { http.DefaultTransport = original })
	data := bytes.Repeat([]byte("arbitrary-file-data-"), 600_000)
	r := uploadTestFile(t, e, "/api/uploads/attachments", "archive.custom-format", data, e.csrf)
	defer r.Body.Close()
	if r.StatusCode != 201 {
		t.Fatalf("arbitrary attachment: %d %s", r.StatusCode, readBody(r.Body))
	}
	var result struct {
		URL  string `json:"url"`
		Size int64  `json:"size"`
		Name string `json:"name"`
	}
	decodeJSON(t, r.Body, &result)
	if !strings.HasPrefix(result.URL, "https://files.example.com/test-vault/attachments/") || result.Size != int64(len(data)) || result.Name != "archive.custom-format" {
		t.Fatalf("invalid upload response: %+v", result)
	}
	if matches, _ := filepath.Glob(filepath.Join(e.dataDir, ".r2-upload-*")); len(matches) != 0 {
		t.Fatal("upload cache was not cleaned")
	}
	csrfResponse := uploadTestFile(t, e, "/api/uploads/attachments", "anything.bin", data[:10], "")
	csrfResponse.Body.Close()
	if csrfResponse.StatusCode != 403 {
		t.Fatalf("attachment missing CSRF accepted: %d", csrfResponse.StatusCode)
	}
	create := e.jsonRequest(e.client, http.MethodPost, "/api/services", map[string]any{"title": "R2 service", "clearPassword": false}, e.csrf)
	var detail serviceDetail
	decodeJSON(t, create.Body, &detail)
	create.Body.Close()
	serviceUpload := uploadTestFile(t, e, "/api/services/"+jsonNumber(detail.Service.ID)+"/screenshots", "config.any-format", data, e.csrf)
	defer serviceUpload.Body.Close()
	if serviceUpload.StatusCode != 201 {
		t.Fatalf("service attachment: %d %s", serviceUpload.StatusCode, readBody(serviceUpload.Body))
	}
	var attachment store.Screenshot
	decodeJSON(t, serviceUpload.Body, &attachment)
	if attachment.ServiceID != detail.Service.ID {
		t.Fatal("attachment not associated with service")
	}
	testResponse := e.jsonRequest(e.client, http.MethodPost, "/api/settings/storage/test", storageSettings{Enabled: true, AccountID: strings.Repeat("a", 32), Bucket: "vault-test", PublicURL: "https://files.example.com", Prefix: "test-vault"}, e.csrf)
	testResponse.Body.Close()
	if testResponse.StatusCode != 200 {
		t.Fatalf("test connection: %d", testResponse.StatusCode)
	}
	if uploaded != 2 {
		t.Fatalf("unexpected R2 uploads: %d", uploaded)
	}
	remove := e.jsonRequest(e.client, http.MethodDelete, "/api/services/"+jsonNumber(detail.Service.ID), nil, e.csrf)
	remove.Body.Close()
	if remove.StatusCode != 204 {
		t.Fatalf("remove service with R2 attachment: %d", remove.StatusCode)
	}
}

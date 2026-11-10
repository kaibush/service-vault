package server

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"service-vault/internal/config"
)

const testAdminPassword = "correct-horse-battery-staple"

type testEnvironment struct {
	t       *testing.T
	dataDir string
	app     *Server
	http    *httptest.Server
	client  *http.Client
	csrf    string
}

func newTestEnvironment(t *testing.T, initialize bool) *testEnvironment {
	t.Helper()
	dataDir := t.TempDir()
	app, err := New(config.Config{
		Address: ":0", DataDir: dataDir,
		MasterKey: bytes.Repeat([]byte{0x41}, 32), SessionSecret: bytes.Repeat([]byte{0x52}, 32),
		SetupToken: "test-setup-token-with-32-characters", CookieSecure: false,
		SessionTTL: time.Hour, MaxUploadBytes: 1024 * 1024,
	})
	if err != nil {
		t.Fatal(err)
	}
	httpServer := httptest.NewServer(app.Handler())
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	environment := &testEnvironment{t: t, dataDir: dataDir, app: app, http: httpServer, client: &http.Client{Jar: jar}}
	t.Cleanup(func() { httpServer.Close(); app.Close() })
	status := environment.status(environment.client)
	environment.csrf = status.CSRFToken
	if initialize {
		response := environment.jsonRequest(environment.client, http.MethodPost, "/api/setup", map[string]any{
			"setupToken": "test-setup-token-with-32-characters",
			"username":   "admin", "password": testAdminPassword, "confirmPassword": testAdminPassword,
		}, environment.csrf)
		defer response.Body.Close()
		if response.StatusCode != http.StatusCreated {
			t.Fatalf("setup returned %d: %s", response.StatusCode, readBody(response.Body))
		}
		var result struct {
			CSRFToken string `json:"csrfToken"`
		}
		decodeJSON(t, response.Body, &result)
		environment.csrf = result.CSRFToken
	}
	return environment
}

type authStatusResponse struct {
	SetupRequired bool   `json:"setupRequired"`
	Authenticated bool   `json:"authenticated"`
	CSRFToken     string `json:"csrfToken"`
}

func (e *testEnvironment) status(client *http.Client) authStatusResponse {
	e.t.Helper()
	response, err := client.Get(e.http.URL + "/api/auth/status")
	if err != nil {
		e.t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		e.t.Fatalf("status returned %d", response.StatusCode)
	}
	var status authStatusResponse
	decodeJSON(e.t, response.Body, &status)
	return status
}

func (e *testEnvironment) jsonRequest(client *http.Client, method, path string, body any, csrf string) *http.Response {
	e.t.Helper()
	encoded, err := json.Marshal(body)
	if err != nil {
		e.t.Fatal(err)
	}
	request, err := http.NewRequest(method, e.http.URL+path, bytes.NewReader(encoded))
	if err != nil {
		e.t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	if csrf != "" {
		request.Header.Set("X-CSRF-Token", csrf)
	}
	response, err := client.Do(request)
	if err != nil {
		e.t.Fatal(err)
	}
	return response
}

func TestSetupRequiresCSRF(t *testing.T) {
	environment := newTestEnvironment(t, false)
	response := environment.jsonRequest(environment.client, http.MethodPost, "/api/setup", map[string]string{
		"setupToken": "test-setup-token-with-32-characters",
		"username":   "admin", "password": testAdminPassword, "confirmPassword": testAdminPassword,
	}, "")
	defer response.Body.Close()
	if response.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 without CSRF, got %d", response.StatusCode)
	}
}

func TestEncryptedServiceAndCredentialFlow(t *testing.T) {
	environment := newTestEnvironment(t, true)
	username := "plain-user-sentinel@example.com"
	password := "plain-password-sentinel"
	notes := "plain-notes-sentinel with deployment details"
	response := environment.jsonRequest(environment.client, http.MethodPost, "/api/services", map[string]any{
		"title": "Portainer", "url": "https://portainer.example.com", "category": "管理",
		"tags": "Docker,VPS", "username": username, "password": password,
		"clearPassword": false, "notes": notes, "favorite": true,
	}, environment.csrf)
	defer response.Body.Close()
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("create service returned %d: %s", response.StatusCode, readBody(response.Body))
	}
	var detail serviceDetail
	decodeJSON(t, response.Body, &detail)
	if detail.Service.ID == 0 || detail.Username != username || detail.Notes != notes {
		t.Fatalf("unexpected service detail: %+v", detail)
	}

	credentialResponse := environment.jsonRequest(environment.client, http.MethodPost,
		"/api/services/"+jsonNumber(detail.Service.ID)+"/credentials", map[string]any{}, environment.csrf)
	defer credentialResponse.Body.Close()
	if credentialResponse.StatusCode != http.StatusOK {
		t.Fatalf("credentials returned %d", credentialResponse.StatusCode)
	}
	var credentials map[string]string
	decodeJSON(t, credentialResponse.Body, &credentials)
	if credentials["username"] != username || credentials["password"] != password {
		t.Fatalf("credentials do not match")
	}

	for _, path := range []string{filepath.Join(environment.dataDir, "vault.db"), filepath.Join(environment.dataDir, "vault.db-wal")} {
		data, err := os.ReadFile(path)
		if err != nil && os.IsNotExist(err) {
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		for _, secret := range []string{username, password, notes} {
			if bytes.Contains(data, []byte(secret)) {
				t.Fatalf("database file %s contains plaintext secret %q", path, secret)
			}
		}
	}
}

func TestEncryptedScreenshotRoundTrip(t *testing.T) {
	environment := newTestEnvironment(t, true)
	response := environment.jsonRequest(environment.client, http.MethodPost, "/api/services", map[string]any{
		"title": "Cockpit", "url": "https://cockpit.example.com", "category": "管理",
		"tags": "", "username": "root", "password": "service-password",
		"clearPassword": false, "notes": "", "favorite": false,
	}, environment.csrf)
	defer response.Body.Close()
	var detail serviceDetail
	decodeJSON(t, response.Body, &detail)

	png := append([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}, []byte("unique-image-plaintext-sentinel")...)
	var requestBody bytes.Buffer
	writer := multipart.NewWriter(&requestBody)
	part, err := writer.CreateFormFile("file", "控制台截图.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(png); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	request, err := http.NewRequest(http.MethodPost, environment.http.URL+"/api/services/"+jsonNumber(detail.Service.ID)+"/screenshots", &requestBody)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", writer.FormDataContentType())
	request.Header.Set("X-CSRF-Token", environment.csrf)
	upload, err := environment.client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer upload.Body.Close()
	if upload.StatusCode != http.StatusCreated {
		t.Fatalf("upload returned %d: %s", upload.StatusCode, readBody(upload.Body))
	}
	var screenshot struct {
		ID int64 `json:"id"`
	}
	decodeJSON(t, upload.Body, &screenshot)

	entries, err := os.ReadDir(filepath.Join(environment.dataDir, "screenshots"))
	if err != nil || len(entries) != 1 {
		t.Fatalf("expected one encrypted screenshot: entries=%d error=%v", len(entries), err)
	}
	encrypted, err := os.ReadFile(filepath.Join(environment.dataDir, "screenshots", entries[0].Name()))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(encrypted, png) || bytes.Contains(encrypted, []byte("unique-image-plaintext-sentinel")) {
		t.Fatal("screenshot file contains plaintext image")
	}

	download, err := environment.client.Get(environment.http.URL + "/api/screenshots/" + jsonNumber(screenshot.ID) + "/content")
	if err != nil {
		t.Fatal(err)
	}
	defer download.Body.Close()
	actual, err := io.ReadAll(download.Body)
	if err != nil {
		t.Fatal(err)
	}
	if download.StatusCode != http.StatusOK || !bytes.Equal(actual, png) {
		t.Fatalf("screenshot round trip failed: status=%d", download.StatusCode)
	}
}

func TestPasswordChangeInvalidatesOtherSessions(t *testing.T) {
	environment := newTestEnvironment(t, true)
	secondJar, _ := cookiejar.New(nil)
	secondClient := &http.Client{Jar: secondJar}
	status := environment.status(secondClient)
	login := environment.jsonRequest(secondClient, http.MethodPost, "/api/login", map[string]string{"username": "admin", "password": testAdminPassword}, status.CSRFToken)
	defer login.Body.Close()
	if login.StatusCode != http.StatusOK {
		t.Fatalf("second login returned %d", login.StatusCode)
	}

	newPassword := "a-different-strong-admin-password"
	change := environment.jsonRequest(environment.client, http.MethodPost, "/api/security/password", map[string]string{
		"currentPassword": testAdminPassword, "newPassword": newPassword, "confirmPassword": newPassword,
	}, environment.csrf)
	defer change.Body.Close()
	if change.StatusCode != http.StatusOK {
		t.Fatalf("password change returned %d: %s", change.StatusCode, readBody(change.Body))
	}

	oldSession, err := secondClient.Get(environment.http.URL + "/api/services")
	if err != nil {
		t.Fatal(err)
	}
	defer oldSession.Body.Close()
	if oldSession.StatusCode != http.StatusUnauthorized {
		t.Fatalf("old session should be invalidated, got %d", oldSession.StatusCode)
	}
}

func decodeJSON(t *testing.T, reader io.Reader, target any) {
	t.Helper()
	if err := json.NewDecoder(reader).Decode(target); err != nil {
		t.Fatal(err)
	}
}

func readBody(reader io.Reader) string {
	value, _ := io.ReadAll(reader)
	return strings.TrimSpace(string(value))
}

func jsonNumber(value int64) string {
	return strings.TrimSpace(string(mustJSON(value)))
}

func mustJSON(value any) []byte {
	encoded, err := json.Marshal(value)
	if err != nil {
		panic(err)
	}
	return encoded
}

package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"testing"

	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
)

func TestUsernameLoginAndMemberPermissions(t *testing.T) {
	e := newTestEnvironment(t, true)
	jar, _ := cookiejar.New(nil)
	member := &http.Client{Jar: jar}
	pre := e.status(member)
	r := e.jsonRequest(member, "POST", "/api/login", map[string]string{"password": testAdminPassword}, pre.CSRFToken)
	r.Body.Close()
	if r.StatusCode != 401 {
		t.Fatal("password-only login still accepted")
	}
	body := map[string]any{"username": "Alice", "displayName": "测试成员", "role": "member", "password": "member-strong-password", "disabled": false}
	r = e.jsonRequest(e.client, "POST", "/api/users", body, "")
	r.Body.Close()
	if r.StatusCode != 403 {
		t.Fatal("user mutation accepted without CSRF")
	}
	r = e.jsonRequest(e.client, "POST", "/api/users", body, e.csrf)
	var created struct {
		User store.User `json:"user"`
	}
	raw := readBody(r.Body)
	r.Body.Close()
	if r.StatusCode != 201 || bytes.Contains([]byte(raw), []byte("member-strong-password")) || bytes.Contains([]byte(raw), []byte("passwordHash")) {
		t.Fatalf("invalid user response: %d %s", r.StatusCode, raw)
	}
	if err := json.Unmarshal([]byte(raw), &created); err != nil {
		t.Fatal(err)
	}
	stored, err := e.app.store.User(context.Background(), created.User.ID)
	if err != nil || !vaultcrypto.CheckPassword(stored.PasswordHash, "member-strong-password") {
		t.Fatal("user password was not hashed")
	}
	body["username"] = "alice"
	r = e.jsonRequest(e.client, "POST", "/api/users", body, e.csrf)
	r.Body.Close()
	if r.StatusCode != 409 {
		t.Fatal("case-insensitive duplicate username accepted")
	}
	r = e.jsonRequest(member, "POST", "/api/login", map[string]string{"username": "ALICE", "password": "member-strong-password"}, pre.CSRFToken)
	var login struct {
		CSRFToken string     `json:"csrfToken"`
		User      store.User `json:"user"`
	}
	decodeJSON(t, r.Body, &login)
	r.Body.Close()
	if r.StatusCode != 200 || login.User.ID != created.User.ID || login.User.Role != "member" {
		t.Fatal("member login failed")
	}
	for _, path := range []string{"/api/users", "/api/providers", "/api/workbench/runner", "/api/workbench/sessions"} {
		r = e.jsonRequest(member, "GET", path, nil, login.CSRFToken)
		r.Body.Close()
		if r.StatusCode != 403 {
			t.Fatalf("member can access admin endpoint %s: %d", path, r.StatusCode)
		}
	}
	r = e.jsonRequest(member, "PUT", "/api/settings/storage", map[string]any{}, login.CSRFToken)
	r.Body.Close()
	if r.StatusCode != 403 {
		t.Fatal("member can change shared storage")
	}
	r = e.jsonRequest(member, "POST", "/api/projects", map[string]string{"name": "unauthorized directory", "directory": "/root/project"}, login.CSRFToken)
	r.Body.Close()
	if r.StatusCode != 403 {
		t.Fatal("member can bind host directories")
	}
	for _, path := range []string{"/api/services", "/api/posts", "/api/accounts", "/api/projects"} {
		r = e.jsonRequest(member, "GET", path, nil, login.CSRFToken)
		r.Body.Close()
		if r.StatusCode != 200 {
			t.Fatalf("shared workspace unavailable: %s", path)
		}
	}
	body["disabled"] = true
	body["password"] = ""
	r = e.jsonRequest(e.client, "PUT", "/api/users/"+jsonNumber(created.User.ID), body, e.csrf)
	r.Body.Close()
	if r.StatusCode != 200 {
		t.Fatal("disable failed")
	}
	if e.status(member).Authenticated {
		t.Fatal("disabled user's session remains valid")
	}
	pre = e.status(member)
	r = e.jsonRequest(member, "POST", "/api/login", map[string]string{"username": "alice", "password": "member-strong-password"}, pre.CSRFToken)
	r.Body.Close()
	if r.StatusCode != 401 {
		t.Fatal("disabled user can login")
	}
	if !e.status(e.client).Authenticated {
		t.Fatal("disabling member logged out administrator")
	}
	body["disabled"] = false
	body["password"] = "reset-member-password"
	r = e.jsonRequest(e.client, "PUT", "/api/users/"+jsonNumber(created.User.ID), body, e.csrf)
	r.Body.Close()
	pre = e.status(member)
	r = e.jsonRequest(member, "POST", "/api/login", map[string]string{"username": "alice", "password": "reset-member-password"}, pre.CSRFToken)
	r.Body.Close()
	if r.StatusCode != 200 {
		t.Fatal("reset/reactivated user cannot login")
	}
	r = e.jsonRequest(e.client, "DELETE", "/api/users/"+jsonNumber(created.User.ID), nil, e.csrf)
	r.Body.Close()
	if r.StatusCode != 204 || e.status(member).Authenticated {
		t.Fatal("deleted user session remains valid")
	}
}

func TestPasswordChangeIsScopedToCurrentUser(t *testing.T) {
	e := newTestEnvironment(t, true)
	r := e.jsonRequest(e.client, "POST", "/api/users", map[string]string{"username": "member", "role": "member", "password": "member-initial-password"}, e.csrf)
	r.Body.Close()
	login := func() (*http.Client, string) {
		jar, _ := cookiejar.New(nil)
		client := &http.Client{Jar: jar}
		pre := e.status(client)
		r := e.jsonRequest(client, "POST", "/api/login", map[string]string{"username": "member", "password": "member-initial-password"}, pre.CSRFToken)
		var data struct {
			CSRFToken string `json:"csrfToken"`
		}
		decodeJSON(t, r.Body, &data)
		r.Body.Close()
		if r.StatusCode != 200 {
			t.Fatal("login failed")
		}
		return client, data.CSRFToken
	}
	first, csrf := login()
	second, _ := login()
	r = e.jsonRequest(first, "POST", "/api/security/password", map[string]string{"currentPassword": "member-initial-password", "newPassword": "member-updated-password", "confirmPassword": "member-updated-password"}, csrf)
	r.Body.Close()
	if r.StatusCode != 200 || !e.status(first).Authenticated || e.status(second).Authenticated || !e.status(e.client).Authenticated {
		t.Fatal("password change affected the wrong sessions")
	}
	admin, _ := e.app.store.UserByUsername(context.Background(), "admin")
	r = e.jsonRequest(e.client, "PUT", "/api/users/"+jsonNumber(admin.ID), map[string]string{"username": "admin", "displayName": "Owner", "role": "member"}, e.csrf)
	r.Body.Close()
	if r.StatusCode != 409 {
		t.Fatal("last admin was demoted")
	}
	r = e.jsonRequest(e.client, "PUT", "/api/users/"+jsonNumber(admin.ID), map[string]string{"username": "owner", "displayName": "Owner", "role": "admin"}, e.csrf)
	var result struct {
		User      store.User `json:"user"`
		CSRFToken string     `json:"csrfToken"`
	}
	decodeJSON(t, r.Body, &result)
	r.Body.Close()
	if r.StatusCode != 200 || result.User.Username != "owner" || result.CSRFToken == "" || !e.status(e.client).Authenticated {
		t.Fatal("self rename failed to refresh login")
	}
}

package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"service-vault/internal/runner"
)

func TestLargeTranscriptKeepsRecentEventsWithinBudget(t *testing.T) {
	session := workSession{}
	for i := 0; i < 200; i++ {
		m := workMessage{Text: strings.Repeat("中文记录", 4000)}
		for j := 0; j < 10; j++ {
			m.Events = append(m.Events, workEvent{ID: "event", Text: strings.Repeat("命令输出", 1000)})
		}
		session.Messages = append(session.Messages, m)
	}
	session.Messages[199].Events[9].ID = "latest"
	boundTranscript(&session)
	bytes, events := 0, 0
	for _, m := range session.Messages {
		bytes += len(m.Text)
		events += len(m.Events)
		if !utf8.ValidString(m.Text) {
			t.Fatal("truncation split a multibyte character")
		}
		for _, e := range m.Events {
			bytes += len(e.Text)
			if !utf8.ValidString(e.Text) {
				t.Fatal("truncation split a command character")
			}
		}
	}
	if bytes > 512*1024 || events != 200 || session.Messages[199].Events[9].ID != "latest" {
		t.Fatalf("unbounded transcript: %d bytes, %d events", bytes, events)
	}
	if !strings.Contains(session.Messages[0].Text, "截断") {
		t.Fatal("missing truncation marker")
	}
}

func TestAccountImportAtomicEncryptedAndPasswordPreserved(t *testing.T) {
	e := newTestEnvironment(t, true)
	importBody := map[string]any{"format": "csv", "content": "项目,名称,账号,密码,备注,创建时间\n项目甲,后台,admin,secret-import-sentinel,记录,2025-01-02\n项目甲,邮箱,mail,another-password,独立备注,2025-02-03\n", "skipDuplicates": true, "commit": false}
	r := e.jsonRequest(e.client, "POST", "/api/accounts/import", importBody, e.csrf)
	if r.StatusCode != 200 {
		t.Fatalf("preview: %s", readBody(r.Body))
	}
	r.Body.Close()
	items, _ := workspaceList[workspaceAccount](e.app, context.Background(), "account")
	if len(items) != 0 {
		t.Fatal("preview wrote accounts")
	}
	importBody["commit"] = true
	r = e.jsonRequest(e.client, "POST", "/api/accounts/import", importBody, e.csrf)
	raw := readBody(r.Body)
	r.Body.Close()
	if r.StatusCode != 200 || strings.Contains(raw, "secret-import-sentinel") {
		t.Fatalf("import returned secrets or failed: %s", raw)
	}
	records, _ := e.app.store.WorkspaceRecords(context.Background(), "account")
	if len(records) != 2 {
		t.Fatal("accounts not committed")
	}
	for _, record := range records {
		if bytes.Contains(record.Data, []byte("secret-import-sentinel")) || bytes.Contains(record.Data, []byte("admin")) {
			t.Fatal("account fields stored without encryption")
		}
	}
	items, _ = workspaceList[workspaceAccount](e.app, context.Background(), "account")
	var first workspaceAccount
	for _, item := range items {
		if item.Label == "后台" {
			first = item
		}
	}
	r = e.jsonRequest(e.client, "PUT", "/api/accounts/"+first.ID, accountInput{ProjectID: first.ProjectID, Label: first.Label, Username: first.Username, Notes: "changed", CreatedAt: first.CreatedAt}, e.csrf)
	r.Body.Close()
	var updated workspaceAccount
	if err := e.app.readWorkspace(context.Background(), "account", first.ID, &updated); err != nil || updated.Password != first.Password || updated.CreatedAt != first.CreatedAt {
		t.Fatal("editing cleared existing password/date")
	}
	r = e.jsonRequest(e.client, "POST", "/api/accounts/"+first.ID+"/reveal", nil, "")
	r.Body.Close()
	if r.StatusCode != 403 {
		t.Fatal("reveal missing CSRF accepted")
	}
	r = e.jsonRequest(e.client, "POST", "/api/accounts/import", importBody, e.csrf)
	raw = readBody(r.Body)
	r.Body.Close()
	if !strings.Contains(raw, `"skipped":2`) {
		t.Fatal("duplicate import was not skipped")
	}
	importBody["content"] = "项目,名称,账号,密码\n项目乙,有效,first,password\n项目乙,,second,password\n"
	r = e.jsonRequest(e.client, "POST", "/api/accounts/import", importBody, e.csrf)
	r.Body.Close()
	if r.StatusCode != 400 {
		t.Fatal("invalid batch accepted")
	}
	items, _ = workspaceList[workspaceAccount](e.app, context.Background(), "account")
	projects, _ := workspaceList[workspaceProject](e.app, context.Background(), "project")
	if len(items) != 2 || len(projects) != 1 {
		t.Fatal("invalid batch partially committed")
	}
}
func TestWorkbenchExecutesPersistsResumesAndCancels(t *testing.T) {
	e := newTestEnvironment(t, true)
	root := t.TempDir()
	binary := filepath.Join(root, "codex")
	script := `#!/bin/sh
prompt=$(cat)
printf '{"type":"thread.started","thread_id":"saved-thread"}\n'
printf '{"type":"error","message":"temporary connection failure; retrying"}\n'
if [ "$prompt" = "slow" ]; then sleep 30; fi
printf '%s\n' "$prompt" > result.txt
printf '{"type":"item.completed","item":{"id":"cmd","type":"command_execution","command":"write result","status":"completed","aggregated_output":"ok"}}\n'
printf '{"type":"item.completed","item":{"id":"reply","type":"agent_message","text":"task completed"}}\n'
printf '{"type":"turn.completed"}\n'
`
	if err := os.WriteFile(binary, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	socket := filepath.Join(t.TempDir(), "runner.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: runner.New(binary, []string{root}).Handler()}
	go server.Serve(listener)
	t.Cleanup(func() { server.Close() })
	t.Setenv("VAULT_RUNNER_SOCKET", socket)
	r := e.jsonRequest(e.client, "POST", "/api/projects", map[string]string{"name": "任务项目", "directory": root}, e.csrf)
	var project workspaceProject
	decodeJSON(t, r.Body, &project)
	r.Body.Close()
	if project.ID == "" {
		t.Fatal("project missing")
	}
	r = e.jsonRequest(e.client, "POST", "/api/workbench/sessions", map[string]string{"projectId": project.ID, "providerId": "local", "sandbox": "workspace-write"}, e.csrf)
	var session workSession
	decodeJSON(t, r.Body, &session)
	r.Body.Close()
	send := func(text string) {
		r = e.jsonRequest(e.client, "POST", "/api/workbench/sessions/"+session.ID+"/messages", map[string]string{"text": text}, e.csrf)
		defer r.Body.Close()
		if r.StatusCode != 202 {
			t.Fatalf("send: %d %s", r.StatusCode, readBody(r.Body))
		}
	}
	wait := func(status string) {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			var current workSession
			_ = e.app.readWorkspace(context.Background(), "session", session.ID, &current)
			if current.Status == status {
				session = current
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatalf("did not reach status %s", status)
	}
	send("write test file")
	wait("completed")
	result, err := os.ReadFile(filepath.Join(root, "result.txt"))
	if err != nil || string(result) != "write test file\n" || session.ThreadID != "saved-thread" || len(session.Messages) != 2 || len(session.Messages[1].Events) != 1 || session.Error != "" {
		t.Fatal("task execution or transcript was not persisted")
	}
	send("continue")
	wait("completed")
	if len(session.Messages) != 4 {
		t.Fatal("conversation lost previous turn")
	}
	send("slow")
	r = e.jsonRequest(e.client, "POST", "/api/workbench/sessions/"+session.ID+"/messages", map[string]string{"text": "overlap"}, e.csrf)
	r.Body.Close()
	if r.StatusCode != 409 {
		t.Fatal("concurrent session task accepted")
	}
	r = e.jsonRequest(e.client, "POST", "/api/workbench/sessions/"+session.ID+"/cancel", nil, e.csrf)
	r.Body.Close()
	wait("cancelled")
	// Startup recovery only loads active transcripts, and must preserve history.
	session.Status = "running"
	if err := e.app.saveWorkspace(context.Background(), "session", session.ID, session); err != nil {
		t.Fatal(err)
	}
	if err := e.app.recoverWorkspace(); err != nil {
		t.Fatal(err)
	}
	var recovered workSession
	if err := e.app.readWorkspace(context.Background(), "session", session.ID, &recovered); err != nil || recovered.Status != "interrupted" || len(recovered.Messages) != len(session.Messages) {
		t.Fatal("startup recovery lost conversation history")
	}
	var summary workSession
	if err := e.app.readWorkspace(context.Background(), "session-summary", session.ID, &summary); err != nil || summary.Status != recovered.Status || len(summary.Messages) != 0 {
		t.Fatal("session summary is inconsistent")
	}
}
func TestProviderSecretsAreRedactedAndPreserved(t *testing.T) {
	e := newTestEnvironment(t, true)
	body := map[string]string{"name": "test", "baseUrl": "https://provider.example/v1", "model": "configured-model", "apiKey": "provider-secret-sentinel"}
	r := e.jsonRequest(e.client, "POST", "/api/providers", body, e.csrf)
	raw, _ := io.ReadAll(r.Body)
	r.Body.Close()
	var provider workspaceProvider
	_ = json.Unmarshal(raw, &provider)
	if r.StatusCode != 200 || bytes.Contains(raw, []byte(body["apiKey"])) || !provider.KeyConfigured {
		t.Fatalf("provider response: %s", raw)
	}
	body["apiKey"] = ""
	r = e.jsonRequest(e.client, "PUT", "/api/providers/"+provider.ID, body, e.csrf)
	r.Body.Close()
	var loaded workspaceProvider
	_ = e.app.readWorkspace(context.Background(), "provider", provider.ID, &loaded)
	if loaded.APIKey != "provider-secret-sentinel" {
		t.Fatal("blank input removed provider key")
	}
	record, _ := e.app.store.WorkspaceRecord(context.Background(), "provider", provider.ID)
	if bytes.Contains(record.Data, []byte(loaded.APIKey)) {
		t.Fatal("provider key stored in plaintext")
	}
}

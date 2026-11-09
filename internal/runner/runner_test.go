package runner

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRunnerDirectoryBoundaryAndExecution(t *testing.T) {
	root := t.TempDir()
	project := filepath.Join(root, "project")
	if err := os.Mkdir(project, 0700); err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(root, "escape")); err != nil {
		t.Fatal(err)
	}
	binary := filepath.Join(t.TempDir(), "codex")
	script := `#!/bin/sh
cat > prompt.txt
printf '%s\n' "$@" > args.txt
printf '{"type":"thread.started","thread_id":"test-thread"}\n'
printf '{"type":"item.completed","item":{"id":"1","type":"agent_message","text":"done"}}\n'
`
	if err := os.WriteFile(binary, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	bridge := New(binary, []string{root})
	server := httptest.NewServer(bridge.Handler())
	defer server.Close()
	run := func(directory string) *httptest.ResponseRecorder {
		input := Request{Directory: directory, Prompt: "create example", Sandbox: "workspace-write", BaseURL: "https://example.test/v1", APIKey: "secret-value", Model: "configured-model"}
		body, _ := json.Marshal(input)
		r := httptest.NewRequest("POST", "/run", bytes.NewReader(body))
		w := httptest.NewRecorder()
		bridge.Handler().ServeHTTP(w, r)
		return w
	}
	for _, path := range []string{outside, filepath.Join(root, "escape")} {
		if w := run(path); w.Code != 400 {
			t.Fatalf("outside project accepted: %d", w.Code)
		}
	}
	w := run(project)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"success":true`) {
		t.Fatalf("run: %d %s", w.Code, w.Body.String())
	}
	args, err := os.ReadFile(filepath.Join(project, "args.txt"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(args, []byte("secret-value")) || !bytes.Contains(args, []byte("configured-model")) || !bytes.Contains(args, []byte("workspace-write")) || !bytes.Contains(args, []byte("--skip-git-repo-check")) {
		t.Fatalf("unsafe or missing CLI arguments: %s", args)
	}
	prompt, err := os.ReadFile(filepath.Join(project, "prompt.txt"))
	if err != nil || string(prompt) != "create example" {
		t.Fatal("task prompt did not reach the project process")
	}
}

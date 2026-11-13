package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func tableRequest(t *testing.T, e *testEnvironment, method, path string, body any, status int, out any) string {
	t.Helper()
	r := e.jsonRequest(e.client, method, path, body, e.csrf)
	defer r.Body.Close()
	raw := readBody(r.Body)
	if r.StatusCode != status {
		t.Fatalf("%s %s: status %d, want %d: %s", method, path, r.StatusCode, status, raw)
	}
	if out != nil {
		if err := json.Unmarshal([]byte(raw), out); err != nil {
			t.Fatal(err)
		}
	}
	return raw
}
func testTable(t *testing.T, e *testEnvironment, cols []accountColumn) accountTable {
	t.Helper()
	var table accountTable
	tableRequest(t, e, "POST", "/api/account-tables", accountTable{Name: "自定义", Columns: cols}, 200, &table)
	return table
}
func TestAccountTablesLegacyCompatibilityAndEncryption(t *testing.T) {
	e := newTestEnvironment(t, true)
	original := workspaceAccount{workspaceMeta: newWorkspaceMeta(), Label: "旧账号", Username: "legacy", Password: "legacy-secret", ProjectID: "legacy-project", Notes: "原有备注"}
	if err := e.app.saveWorkspace(context.Background(), "project", "legacy-project", workspaceProject{workspaceMeta: workspaceMeta{ID: "legacy-project"}, Name: "旧项目"}); err != nil {
		t.Fatal(err)
	}
	if err := e.app.saveWorkspace(context.Background(), "account", original.ID, original); err != nil {
		t.Fatal(err)
	}
	var data struct {
		Table accountTable `json:"table"`
		Rows  []accountRow `json:"rows"`
	}
	raw := tableRequest(t, e, "GET", "/api/account-tables/project:legacy-project/rows", nil, 200, &data)
	if len(data.Rows) != 1 || data.Rows[0].ID != original.ID || data.Rows[0].Values["username"] != "legacy" || !data.Rows[0].Secrets["password"] || strings.Contains(raw, "legacy-secret") {
		t.Fatal("legacy rows not adapted/redacted")
	}
	data.Table.Columns = append(data.Table.Columns, accountColumn{ID: "enabled", Name: "启用", Type: "switch", Width: 140, Default: true})
	data.Table.Columns[0].Name = "平台"
	tableRequest(t, e, "PUT", "/api/account-tables/project:legacy-project", data.Table, 200, &data.Table)
	tableRequest(t, e, "GET", "/api/account-tables/project:legacy-project/rows", nil, 200, &data)
	if data.Rows[0].Values["enabled"] != true || data.Rows[0].ID != original.ID {
		t.Fatal("schema evolution lost legacy row/default")
	}
	raw = tableRequest(t, e, "POST", "/api/account-tables/project:legacy-project/rows/"+original.ID+"/reveal", map[string]any{"columnId": "password"}, 200, nil)
	if !strings.Contains(raw, "legacy-secret") {
		t.Fatal("schema edit lost password")
	}
	records, err := e.app.store.WorkspaceRecords(context.Background(), "account")
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(records[0].Data, []byte("legacy-secret")) || bytes.Contains(records[0].Data, []byte("原有备注")) {
		t.Fatal("unencrypted record")
	}
	// Turning a legacy public column into a password must also redact the old API.
	for i := range data.Table.Columns {
		if data.Table.Columns[i].ID == "username" {
			data.Table.Columns[i].Type = "password"
		}
	}
	tableRequest(t, e, "PUT", "/api/account-tables/project:legacy-project", data.Table, 200, &data.Table)
	raw = tableRequest(t, e, "GET", "/api/accounts", nil, 200, nil)
	if strings.Contains(raw, `"username":"legacy"`) || strings.Contains(raw, "legacy-secret") || strings.Contains(raw, `"values"`) {
		t.Fatal("legacy API disclosed a custom secret")
	}
	// Saving another field through an old form must not clear a retyped secret.
	tableRequest(t, e, "PUT", "/api/accounts/"+original.ID, map[string]any{"projectId": "legacy-project", "label": "更新名称", "username": "", "notes": "更新备注", "url": ""}, 200, nil)
	raw = tableRequest(t, e, "POST", "/api/account-tables/project:legacy-project/rows/"+original.ID+"/reveal", map[string]any{"columnId": "username"}, 200, nil)
	if !strings.Contains(raw, `"value":"legacy"`) {
		t.Fatal("legacy edit cleared a retyped password")
	}
	tableRequest(t, e, "GET", "/api/account-tables/project:legacy-project/rows", nil, 200, &data)
	if data.Rows[0].Values["label"] != "更新名称" || data.Rows[0].Values["notes"] != "更新备注" {
		t.Fatal("legacy edit did not update compatible fields")
	}
}
func TestAccountTablesPatchConflictTypesAndAtomicSchema(t *testing.T) {
	e := newTestEnvironment(t, true)
	table := testTable(t, e, []accountColumn{{ID: "name", Name: "名称", Type: "text", Width: 200, Required: true}, {ID: "secret", Name: "密码", Type: "password", Width: 200}, {ID: "active", Name: "开关", Type: "switch", Width: 140, Default: true}, {ID: "quota", Name: "额度", Type: "text", Width: 140}})
	path := "/api/account-tables/" + table.ID
	var row accountRow
	raw := tableRequest(t, e, "POST", path+"/rows", map[string]any{"tableRevision": table.Revision, "values": map[string]any{"name": "record", "secret": "secret-sentinel", "quota": "12.5"}}, 200, &row)
	if strings.Contains(raw, "secret-sentinel") || !row.Secrets["secret"] || row.Values["active"] != true {
		t.Fatal("secret/default invalid")
	}
	initial := row
	patch := func(revision int, values map[string]any) map[string]any {
		return map[string]any{"tableRevision": table.Revision, "revision": revision, "values": values}
	}
	tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, patch(row.Revision, map[string]any{"active": false}), 200, &row)
	if row.Values["active"] != false || !row.Secrets["secret"] {
		t.Fatal("patch lost password or false")
	}
	tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, patch(initial.Revision, map[string]any{"name": "stale"}), 409, nil)
	tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, patch(row.Revision, map[string]any{"active": "yes"}), 400, nil)
	tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, patch(row.Revision, map[string]any{"name": nil}), 400, nil)
	tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, patch(row.Revision, map[string]any{"unknown": "data"}), 400, nil)
	// Convert text to a number, preserve stable IDs and the original password.
	oldRevision := table.Revision
	table.Columns[3].Type = "number"
	tableRequest(t, e, "PUT", path, table, 200, &table)
	var data struct {
		Table accountTable `json:"table"`
		Rows  []accountRow `json:"rows"`
	}
	tableRequest(t, e, "GET", path+"/rows", nil, 200, &data)
	row = data.Rows[0]
	if row.Values["quota"] != 12.5 || row.Values["name"] != "record" || !row.Secrets["secret"] {
		t.Fatal("type conversion corrupted row")
	}
	tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, map[string]any{"tableRevision": oldRevision, "revision": row.Revision, "values": map[string]any{"quota": 5}}, 409, nil)
	// A failed conversion must not delete another column or partially change records.
	invalid := table
	invalid.Columns = append([]accountColumn(nil), table.Columns...)
	invalid.Columns[0].Type = "number"
	invalid.Columns = invalid.Columns[:3]
	tableRequest(t, e, "PUT", path, invalid, 400, nil)
	tableRequest(t, e, "GET", path+"/rows", nil, 200, &data)
	if data.Table.Revision != table.Revision || len(data.Table.Columns) != 4 || data.Rows[0].Values["quota"] != 12.5 {
		t.Fatal("failed schema mutation was not atomic")
	}
	invalid = table
	invalid.Columns = append([]accountColumn(nil), table.Columns...)
	invalid.Columns[1].Type = "text"
	raw = tableRequest(t, e, "PUT", path, invalid, 400, nil)
	if strings.Contains(raw, "secret-sentinel") {
		t.Fatal("validation leaked a secret")
	}
	// Remove a field and ensure its value is gone in storage too.
	table.Columns = table.Columns[:3]
	tableRequest(t, e, "PUT", path, table, 200, &table)
	var stored workspaceAccount
	if err := e.app.readWorkspace(context.Background(), "account", row.ID, &stored); err != nil {
		t.Fatal(err)
	}
	if _, ok := stored.Values["quota"]; ok {
		t.Fatal("deleted column data survived")
	}
	row = accountAsRow(stored, table)
	tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, patch(row.Revision, map[string]any{"secret": nil}), 200, &row)
	if row.Secrets["secret"] {
		t.Fatal("explicit clear retained password")
	}
	tableRequest(t, e, "DELETE", path+"/rows/"+row.ID, map[string]any{"revision": row.Revision}, 204, nil)
	tableRequest(t, e, "GET", path+"/rows", nil, 200, &data)
	if len(data.Rows) != 0 {
		t.Fatal("record was not deleted")
	}
}
func TestAccountTablesIsolationValidationAndDeletion(t *testing.T) {
	e := newTestEnvironment(t, true)
	columns := []accountColumn{{ID: "value", Name: "值", Type: "select", Options: []string{"A", "B"}, Width: 180}, {ID: "tags", Name: "标签", Type: "multiselect", Options: []string{"one", "two"}, Width: 180}, {ID: "url", Name: "链接", Type: "url", Width: 180}, {ID: "date", Name: "日期", Type: "date", Width: 180}}
	first := testTable(t, e, columns)
	second := testTable(t, e, columns)
	path := "/api/account-tables/" + first.ID
	var row accountRow
	tableRequest(t, e, "POST", path+"/rows", map[string]any{"tableRevision": first.Revision, "values": map[string]any{"value": "A", "tags": []string{"one", "two"}, "date": "2026-11-12", "url": "https://example.com"}}, 200, &row)
	for _, values := range []map[string]any{{"value": "other"}, {"tags": []string{"one", "one"}}, {"url": "javascript:alert(1)"}, {"date": "2026-02-30"}} {
		tableRequest(t, e, "PATCH", path+"/rows/"+row.ID, map[string]any{"revision": row.Revision, "tableRevision": first.Revision, "values": values}, 400, nil)
	}
	tableRequest(t, e, "PATCH", "/api/account-tables/"+second.ID+"/rows/"+row.ID, map[string]any{"revision": row.Revision, "tableRevision": second.Revision, "values": map[string]any{"value": "B"}}, 404, nil)
	tableRequest(t, e, "POST", "/api/account-tables/"+second.ID+"/rows/"+row.ID+"/reveal", map[string]any{"columnId": "value"}, 404, nil)
	response := e.jsonRequest(e.client, "POST", path+"/rows/"+row.ID+"/reveal", map[string]any{"columnId": "value"}, "")
	response.Body.Close()
	if response.StatusCode != 403 {
		t.Fatal("reveal without CSRF accepted")
	}
	invalid := first
	invalid.Columns = append([]accountColumn(nil), columns...)
	invalid.Columns[1].ID = "value"
	tableRequest(t, e, "PUT", path, invalid, 400, nil)
	tableRequest(t, e, "DELETE", path, map[string]any{"revision": first.Revision}, 204, nil)
	if err := e.app.readWorkspace(context.Background(), "account", row.ID, &workspaceAccount{}); !isNotFound(err) {
		t.Fatalf("deleted table left orphan row: %v", err)
	}
	tableRequest(t, e, "GET", "/api/account-tables/"+second.ID+"/rows", nil, 200, nil)
	tableRequest(t, e, "DELETE", "/api/account-tables/default", map[string]any{"revision": 0}, 400, nil)
	// API authentication is required for both metadata and rows.
	unauth := newTestEnvironment(t, false)
	for _, endpoint := range []string{"/api/account-tables", fmt.Sprintf("/api/account-tables/%s/rows", second.ID)} {
		tableRequest(t, unauth, "GET", endpoint, nil, 401, nil)
	}
}

func TestAccountTablesDefaultsAndProjectReferences(t *testing.T) {
	e := newTestEnvironment(t, true)
	var project workspaceProject
	tableRequest(t, e, "POST", "/api/projects", map[string]string{"name": "关联项目"}, 200, &project)
	table := testTable(t, e, []accountColumn{{ID: "project", Name: "项目", Type: "project", Width: 180}, {ID: "enabled", Name: "必填开关", Type: "switch", Width: 140, Required: true, Default: false}})
	path := "/api/account-tables/" + table.ID
	var row accountRow
	tableRequest(t, e, "POST", path+"/rows", map[string]any{"tableRevision": table.Revision, "values": map[string]any{"project": project.ID}}, 200, &row)
	if row.Values["enabled"] != false {
		t.Fatal("false default did not satisfy required switch")
	}
	tableRequest(t, e, "DELETE", "/api/projects/"+project.ID, nil, 409, nil)
	tableRequest(t, e, "DELETE", path+"/rows/"+row.ID, map[string]any{"revision": row.Revision}, 204, nil)
	table.Columns[0].Default = project.ID
	tableRequest(t, e, "PUT", path, table, 200, &table)
	tableRequest(t, e, "DELETE", "/api/projects/"+project.ID, nil, 409, nil)
	table.Columns[0].Default = "missing-project"
	tableRequest(t, e, "PUT", path, table, 400, nil)
	table.Columns[0].Default = nil
	tableRequest(t, e, "PUT", path, table, 200, &table)
	tableRequest(t, e, "DELETE", "/api/projects/"+project.ID, nil, 204, nil)
	// A retyped legacy column must not receive the old automatic timestamp.
	legacy := defaultAccountTable()
	for i := range legacy.Columns {
		if legacy.Columns[i].ID == "createdAt" {
			legacy.Columns[i].Type = "number"
			legacy.Columns[i].Default = 42
		}
	}
	tableRequest(t, e, "PUT", "/api/account-tables/default", legacy, 200, &legacy)
	tableRequest(t, e, "POST", "/api/account-tables/default/rows", map[string]any{"tableRevision": legacy.Revision, "values": map[string]any{}}, 200, &row)
	if row.Values["createdAt"] != float64(42) {
		t.Fatal("legacy timestamp overrode configured type/default")
	}
}

package server

import (
	"bytes"
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

type projectTableData struct {
	Table accountTable `json:"table"`
	Rows  []accountRow `json:"rows"`
}

func TestProjectAccountTableMigrationAndIsolation(t *testing.T) {
	e := newTestEnvironment(t, true)
	ctx := context.Background()
	// Recreate a pre-upgrade database: one edited shared table, two projects,
	// both legacy formats, a custom table and unassigned records.
	base := defaultAccountTable()
	base.Name = "旧总表"
	base.Revision = 7
	base.Columns[0].Name = "平台"
	base.Columns[1].Type = "password"
	base.Columns[2].Width = 360
	base.Columns[3].Hidden = true
	base.Columns = append(base.Columns, accountColumn{ID: "enabled", Name: "已启用", Type: "switch", Width: 140, Default: false}, accountColumn{ID: "projectId", Name: "项目", Type: "project", Width: 160})
	if err := e.app.saveWorkspace(ctx, "account-table", base.ID, base); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"alpha", "beta"} {
		project := workspaceProject{workspaceMeta: workspaceMeta{ID: id}, Name: id}
		if err := e.app.saveWorkspace(ctx, "project", id, project); err != nil {
			t.Fatal(err)
		}
	}
	originals := []workspaceAccount{
		{workspaceMeta: newWorkspaceMeta(), ProjectID: "alpha", Label: "甲账号", Username: "alpha-private", Password: "alpha-secret"},
		{workspaceMeta: newWorkspaceMeta(), ProjectID: "beta", TableID: "default", Values: map[string]any{"label": "乙账号", "username": "beta-private", "password": "beta-secret", "enabled": false}},
		{workspaceMeta: newWorkspaceMeta(), Label: "未归属", Password: "unassigned-secret"},
	}
	for _, account := range originals {
		if err := e.app.saveWorkspace(ctx, "account", account.ID, account); err != nil {
			t.Fatal(err)
		}
	}
	custom := testTable(t, e, []accountColumn{{ID: "value", Name: "自定义", Type: "text", Width: 200}})
	before, err := e.app.store.WorkspaceRecords(ctx, "account")
	if err != nil {
		t.Fatal(err)
	}
	if err := e.app.store.DeleteWorkspaceRecord(ctx, "migration", "account-project-tables-v1"); err != nil {
		t.Fatal(err)
	}
	if err := e.app.initProjectAccountTables(ctx); err != nil {
		t.Fatal(err)
	}
	after, err := e.app.store.WorkspaceRecords(ctx, "account")
	if err != nil || !reflect.DeepEqual(before, after) {
		t.Fatal("migration rewrote account records", err)
	}
	var alpha, beta, unassigned projectTableData
	tableRequest(t, e, "GET", "/api/account-tables/project:alpha/rows", nil, 200, &alpha)
	raw := tableRequest(t, e, "GET", "/api/account-tables/project:beta/rows", nil, 200, &beta)
	tableRequest(t, e, "GET", "/api/account-tables/default/rows", nil, 200, &unassigned)
	if len(alpha.Rows) != 1 || len(beta.Rows) != 1 || len(unassigned.Rows) != 1 || alpha.Rows[0].ID != originals[0].ID || beta.Rows[0].ID != originals[1].ID {
		t.Fatal("project rows not isolated")
	}
	if !reflect.DeepEqual(alpha.Table.Columns, beta.Table.Columns) || alpha.Table.Columns[0].Name != "平台" || !beta.Rows[0].Secrets["username"] || strings.Contains(raw, "beta-private") {
		t.Fatal("migration lost shared schema or disclosed passwords")
	}
	betaSnapshot, _ := json.Marshal(beta)
	// Rename, reorder, hide, resize, change types, add a default and delete a
	// secret column in alpha. None of those edits may touch beta.
	cols := append([]accountColumn(nil), alpha.Table.Columns...)
	cols[0].Name, cols[0].Width, cols[0].Type = "甲专用", 420, "textarea"
	cols[2].Hidden = true
	cols = append(cols[:1], cols[2:]...) // delete username only in alpha
	cols[0], cols[1] = cols[1], cols[0]
	cols = append(cols, accountColumn{ID: "quota", Name: "额度", Type: "number", Width: 160, Default: float64(12)})
	alpha.Table.Columns = cols
	tableRequest(t, e, "PUT", "/api/account-tables/project:alpha", alpha.Table, 200, &alpha.Table)
	tableRequest(t, e, "GET", "/api/account-tables/project:beta/rows", nil, 200, &beta)
	current, _ := json.Marshal(beta)
	if !bytes.Equal(betaSnapshot, current) {
		t.Fatal("editing alpha changed beta")
	}
	tableRequest(t, e, "GET", "/api/account-tables/project:alpha/rows", nil, 200, &alpha)
	if alpha.Rows[0].Values["quota"] != float64(12) {
		t.Fatal("project default not applied")
	}
	for _, project := range []string{"alpha", "beta"} {
		row := alpha.Rows[0]
		if project == "beta" {
			row = beta.Rows[0]
		}
		raw := tableRequest(t, e, "POST", "/api/account-tables/project:"+project+"/rows/"+row.ID+"/reveal", map[string]any{"columnId": "password"}, 200, nil)
		if !strings.Contains(raw, project+"-secret") {
			t.Fatal("password lost")
		}
	}
	// Restart migration is idempotent and later edits to unassigned don't
	// propagate into either existing or newly created projects.
	if err := e.app.initProjectAccountTables(ctx); err != nil {
		t.Fatal(err)
	}
	unassigned.Table.Columns[0].Name = "未分配专用"
	tableRequest(t, e, "PUT", "/api/account-tables/default", unassigned.Table, 200, nil)
	var gamma workspaceProject
	tableRequest(t, e, "POST", "/api/projects", map[string]any{"name": "gamma"}, 200, &gamma)
	var fresh projectTableData
	tableRequest(t, e, "GET", "/api/account-tables/"+projectAccountTableID(gamma.ID)+"/rows", nil, 200, &fresh)
	if fresh.Table.Columns[0].Name != "名称" || fresh.Table.Columns[1].Type != "text" {
		t.Fatal("new project inherited another project's edits")
	}
	tableRequest(t, e, "GET", "/api/account-tables/"+custom.ID+"/rows", nil, 200, &fresh)
	if !reflect.DeepEqual(fresh.Table, custom) {
		t.Fatal("migration changed custom table")
	}
}

func TestProjectAccountTableOwnershipAndImport(t *testing.T) {
	e := newTestEnvironment(t, true)
	var first, second workspaceProject
	tableRequest(t, e, "POST", "/api/projects", map[string]any{"name": "项目甲"}, 200, &first)
	tableRequest(t, e, "POST", "/api/projects", map[string]any{"name": "项目乙"}, 200, &second)
	path := "/api/account-tables/" + projectAccountTableID(first.ID)
	other := "/api/account-tables/" + projectAccountTableID(second.ID)
	var data projectTableData
	tableRequest(t, e, "GET", path+"/rows", nil, 200, &data)
	data.Table.Columns = append(data.Table.Columns, accountColumn{ID: "quota", Name: "甲额度", Type: "number", Width: 140, Default: float64(17)})
	tableRequest(t, e, "PUT", path, data.Table, 200, &data.Table)
	var row accountRow
	tableRequest(t, e, "POST", path+"/rows", map[string]any{"tableRevision": data.Table.Revision, "values": map[string]any{"label": "只属于甲", "password": "private"}}, 200, &row)
	var stored workspaceAccount
	if err := e.app.readWorkspace(context.Background(), "account", row.ID, &stored); err != nil || stored.ProjectID != first.ID {
		t.Fatal("new row lost project ownership", err)
	}
	tableRequest(t, e, "PATCH", other+"/rows/"+row.ID, map[string]any{"tableRevision": 0, "revision": row.Revision, "values": map[string]any{"label": "wrong"}}, 404, nil)
	tableRequest(t, e, "POST", other+"/rows/"+row.ID+"/reveal", map[string]any{"columnId": "password"}, 404, nil)
	tableRequest(t, e, "DELETE", other+"/rows/"+row.ID, map[string]any{"revision": row.Revision}, 404, nil)
	changed := data.Table
	changed.ProjectID = second.ID
	tableRequest(t, e, "PUT", path, changed, 400, nil)
	tableRequest(t, e, "DELETE", path, map[string]any{"revision": data.Table.Revision}, 400, nil)
	// Default/required rules follow each destination, including projects
	// created within an atomic CSV import and previews that must not write.
	input := map[string]any{"format": "csv", "content": "项目,名称,账号,密码\n项目甲,导入甲,a,secret-a\n项目乙,导入乙,b,secret-b\n新项目,导入新,c,secret-c", "commit": false}
	before, _ := e.app.store.WorkspaceRecords(context.Background(), "account-table")
	tableRequest(t, e, "POST", "/api/accounts/import", input, 200, nil)
	after, _ := e.app.store.WorkspaceRecords(context.Background(), "account-table")
	if !reflect.DeepEqual(before, after) {
		t.Fatal("preview wrote schemas")
	}
	input["commit"] = true
	tableRequest(t, e, "POST", "/api/accounts/import", input, 200, nil)
	tableRequest(t, e, "GET", path+"/rows", nil, 200, &data)
	if len(data.Rows) != 2 {
		t.Fatal("import ignored target project")
	}
	for _, row := range data.Rows {
		if row.Values["quota"] != float64(17) {
			t.Fatal("import ignored project default")
		}
	}
	data = projectTableData{}
	tableRequest(t, e, "GET", other+"/rows", nil, 200, &data)
	if len(data.Rows) != 1 || data.Rows[0].Values["quota"] != nil {
		t.Fatal("import used another project's schema")
	}
	tableRequest(t, e, "DELETE", "/api/projects/"+first.ID, nil, 409, nil)
	// Even with no project reference column, an owned custom table keeps
	// the project in use. Once empty, project deletion cleans all its schemas.
	var custom accountTable
	tableRequest(t, e, "POST", "/api/account-tables", accountTable{Name: "乙自定义", ProjectID: second.ID, Columns: []accountColumn{{ID: "secret", Name: "密钥", Type: "password", Width: 180}}}, 200, &custom)
	tableRequest(t, e, "POST", "/api/account-tables/"+custom.ID+"/rows", map[string]any{"tableRevision": custom.Revision, "values": map[string]any{"secret": "custom"}}, 200, &row)
	tableRequest(t, e, "DELETE", other+"/rows/"+data.Rows[0].ID, map[string]any{"revision": data.Rows[0].Revision}, 204, nil)
	tableRequest(t, e, "DELETE", "/api/projects/"+second.ID, nil, 409, nil)
	tableRequest(t, e, "DELETE", "/api/account-tables/"+custom.ID+"/rows/"+row.ID, map[string]any{"revision": row.Revision}, 204, nil)
	tableRequest(t, e, "DELETE", "/api/projects/"+second.ID, nil, 204, nil)
	tableRequest(t, e, "GET", other+"/rows", nil, 404, nil)
	tableRequest(t, e, "GET", "/api/account-tables/"+custom.ID+"/rows", nil, 404, nil)
	// Invalid project references cannot create orphaned tables.
	tableRequest(t, e, "POST", "/api/account-tables", accountTable{Name: "不存在", ProjectID: "missing", Columns: custom.Columns}, 404, nil)
}

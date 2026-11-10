package server

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"
)

const accountCSVHeader = "项目,名称,账号,密码,备注,网址,创建时间\n"
const accountCSVRow = `"示例项目","测试账号","demo@example.com"," test,!""pass ","可用 · 已激活(25 USD, spent 0) · zone=yg_gb","https://example.com/login","2025/11/03 11:13"`

func TestParseAccountsCSV(t *testing.T) {
	want := importAccount{Project: "示例项目", Label: "测试账号", Username: "demo@example.com", Password: " test,!\"pass ", Notes: "可用 · 已激活(25 USD, spent 0) · zone=yg_gb", URL: "https://example.com/login", CreatedAt: "2025/11/03 11:13"}
	for _, tc := range []struct {
		name, content string
		want          []importAccount
	}{
		{"header", accountCSVHeader + accountCSVRow, []importAccount{want}},
		{"headerless single row", accountCSVRow, []importAccount{want}},
		{"headerless multiple rows", accountCSVRow + "\n" + accountCSVRow, []importAccount{want, want}},
		{"BOM and CRLF", "\ufeff\r\n" + strings.ReplaceAll(accountCSVHeader+accountCSVRow+"\n", "\n", "\r\n"), []importAccount{want}},
		{"headerless BOM", "\ufeff" + accountCSVRow, []importAccount{want}},
		{"English header", "PROJECT,Label,USERNAME,password,notes,URL,CreatedAt\n" + accountCSVRow, []importAccount{want}},
		{"reordered subset", "用户名,名称,项目,创建时间\ndemo@example.com,测试账号,示例项目,2025/11/03 11:13", []importAccount{{Project: want.Project, Label: want.Label, Username: want.Username, CreatedAt: want.CreatedAt}}},
		{"name only", "名称\n测试账号", []importAccount{{Label: "测试账号"}}},
		{"quoted newline", "名称,备注\n测试账号,\"第一行\n第二行,带逗号\"", []importAccount{{Label: "测试账号", Notes: "第一行\n第二行,带逗号"}}},
		{"data containing a header word", `"项目","测试账号","demo@example.com","pass","备注","https://example.com","2025/11/03"`, []importAccount{{Project: "项目", Label: "测试账号", Username: want.Username, Password: "pass", Notes: "备注", URL: "https://example.com", CreatedAt: "2025/11/03"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := parseAccountsImport("csv", tc.content)
			if err != nil || !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("parsed rows differ: count=%d, error=%v", len(got), err)
			}
		})
	}
}

func TestParseAccountsCSVErrors(t *testing.T) {
	for _, tc := range []struct{ name, content, errorText string }{
		{"empty", "", "CSV 内容为空"},
		{"header only", accountCSVHeader, "只有表头"},
		{"incomplete headerless row", "示例项目,测试账号,demo@example.com,pass", "7 列"},
		{"duplicate field", "名称,账号名称,密码\n测试账号,测试账号,pass", "重复"},
		{"missing label", "项目,账号,密码\n示例项目,demo@example.com,pass", "名称"},
		{"bad first line quotes", `"示例项目"bad,测试账号`, "格式错误"},
		{"bad later quotes", accountCSVHeader + accountCSVRow + "\n\"unclosed", "line 3"},
		{"column count after multiline field", "名称,备注\n测试账号,\"第一行\n第二行\"\n错误,额外,列", "第 4 行"},
		{"limit", strings.Repeat(accountCSVRow+"\n", 5001), "5000"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := parseAccountsImport("csv", tc.content)
			if err == nil || !strings.Contains(err.Error(), tc.errorText) {
				t.Fatalf("expected %q, got %v", tc.errorText, err)
			}
		})
	}
	rows, err := parseAccountsImport("csv", strings.Repeat(accountCSVRow+"\n", 5000))
	if err != nil || len(rows) != 5000 {
		t.Fatalf("5000 records should be accepted: count=%d error=%v", len(rows), err)
	}
}

func TestImportTimeFormats(t *testing.T) {
	for _, tc := range []struct {
		value string
		want  time.Time
	}{
		{"2026/11/03 11:13", time.Date(2026, 11, 3, 11, 13, 0, 0, time.UTC)},
		{" 2025/11/03 11:13:42 ", time.Date(2025, 11, 3, 11, 13, 42, 0, time.UTC)},
		{"2025/11/03", time.Date(2025, 11, 3, 0, 0, 0, 0, time.UTC)},
		{"2025-11-03 11:13", time.Date(2025, 11, 3, 11, 13, 0, 0, time.UTC)},
		{"2025-11-03 11:13:42", time.Date(2025, 11, 3, 11, 13, 42, 0, time.UTC)},
		{"2025-11-03", time.Date(2025, 11, 3, 0, 0, 0, 0, time.UTC)},
		{"2025-11-03T11:13:42+08:00", time.Date(2025, 11, 3, 3, 13, 42, 0, time.UTC)},
		{"1735689600", time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)},
	} {
		t.Run(tc.value, func(t *testing.T) {
			got, err := importTime(tc.value)
			if err != nil || got != tc.want.Unix() {
				t.Fatalf("date parsed incorrectly: got=%d error=%v", got, err)
			}
		})
	}
	for _, value := range []string{"2025/02/30 11:13", "2025/13/03", "2025/11/03 25:00", "not-a-date"} {
		if _, err := importTime(value); err == nil {
			t.Fatalf("invalid date accepted: %s", value)
		}
	}
}

func TestAccountImportHeaderlessAndSlashDates(t *testing.T) {
	e := newTestEnvironment(t, true)
	body := map[string]any{"format": "csv", "content": accountCSVRow, "skipDuplicates": true, "commit": false}
	run := func(wantStatus, imported, skipped int) {
		t.Helper()
		r := e.jsonRequest(e.client, "POST", "/api/accounts/import", body, e.csrf)
		defer r.Body.Close()
		raw := readBody(r.Body)
		if r.StatusCode != wantStatus || strings.Contains(raw, "test,!") || strings.Contains(raw, `"password":`) {
			t.Fatalf("unexpected import response: status=%d", r.StatusCode)
		}
		if wantStatus == 200 {
			var result struct{ Imported, Skipped int }
			if err := json.Unmarshal([]byte(raw), &result); err != nil || result.Imported != imported || result.Skipped != skipped {
				t.Fatalf("unexpected import counts: %+v error=%v", result, err)
			}
		}
	}
	run(200, 1, 0)
	accounts, _ := workspaceList[workspaceAccount](e.app, context.Background(), "account")
	projects, _ := workspaceList[workspaceProject](e.app, context.Background(), "project")
	if len(accounts) != 0 || len(projects) != 0 {
		t.Fatal("preview changed stored data")
	}
	body["commit"] = true
	run(200, 1, 0)
	accounts, _ = workspaceList[workspaceAccount](e.app, context.Background(), "account")
	if len(accounts) != 1 || accounts[0].Password != " test,!\"pass " || accounts[0].CreatedAt != time.Date(2025, 11, 3, 11, 13, 0, 0, time.UTC).Unix() {
		t.Fatal("stored fields or date changed")
	}
	body["content"] = accountCSVHeader + accountCSVRow
	run(200, 0, 1)
	body["content"] = strings.ReplaceAll(accountCSVRow, "示例项目", "另一个项目") + "\n" + strings.ReplaceAll(accountCSVRow, "2025/11/03 11:13", "2025/02/30 11:13")
	run(400, 0, 0)
	accounts, _ = workspaceList[workspaceAccount](e.app, context.Background(), "account")
	projects, _ = workspaceList[workspaceProject](e.app, context.Background(), "project")
	if len(accounts) != 1 || len(projects) != 1 {
		t.Fatal("invalid date caused a partial import")
	}
}

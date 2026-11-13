package server

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"service-vault/internal/store"
)

const defaultAccountTableID = "default"

type accountColumn struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Type     string   `json:"type"`
	Width    int      `json:"width"`
	Hidden   bool     `json:"hidden"`
	Required bool     `json:"required"`
	Options  []string `json:"options,omitempty"`
	Default  any      `json:"default,omitempty"`
}
type accountTable struct {
	workspaceMeta
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Columns     []accountColumn `json:"columns"`
	Revision    int             `json:"revision"`
	ProjectID   string          `json:"projectId"`
}
type accountRow struct {
	workspaceMeta
	Revision int             `json:"revision"`
	Values   map[string]any  `json:"values"`
	Secrets  map[string]bool `json:"secrets"`
}

func defaultAccountTable() accountTable {
	return accountTable{workspaceMeta: workspaceMeta{ID: defaultAccountTableID}, Name: "未分配项目", Description: "选择项目后，可单独设置该项目的列和编排。", Columns: []accountColumn{
		{ID: "label", Name: "名称", Type: "text", Width: 200},
		{ID: "username", Name: "账号", Type: "text", Width: 220},
		{ID: "password", Name: "密码", Type: "password", Width: 200},
		{ID: "url", Name: "登录网址", Type: "url", Width: 220},
		{ID: "notes", Name: "备注", Type: "textarea", Width: 260},
		{ID: "createdAt", Name: "创建时间", Type: "datetime", Width: 200},
	}}
}
func (s *Server) accountTable(ctx context.Context, id string) (accountTable, error) {
	var table accountTable
	err := s.readWorkspace(ctx, "account-table", id, &table)
	if isNotFound(err) && id == defaultAccountTableID {
		return defaultAccountTable(), nil
	}
	if isNotFound(err) && strings.HasPrefix(id, projectAccountTablePrefix) {
		var project workspaceProject
		if err = s.readWorkspace(ctx, "project", strings.TrimPrefix(id, projectAccountTablePrefix), &project); err == nil {
			return projectAccountTable(project, defaultAccountTable()), nil
		}
	}
	return table, err
}
func tableID(a workspaceAccount) string {
	if a.TableID == "" || a.TableID == defaultAccountTableID {
		if a.ProjectID != "" {
			return projectAccountTableID(a.ProjectID)
		}
		return defaultAccountTableID
	}
	return a.TableID
}
func rawAccountValues(a workspaceAccount) map[string]any {
	values := map[string]any{}
	if isPrimaryAccountTable(tableID(a)) {
		values = map[string]any{"label": a.Label, "projectId": a.ProjectID, "username": a.Username, "password": a.Password, "url": a.URL, "notes": a.Notes, "createdAt": time.Unix(a.CreatedAt, 0).UTC().Format("2006-01-02T15:04:05")}
	}
	for k, v := range a.Values {
		values[k] = v
	}
	return values
}
func accountAsRow(a workspaceAccount, t accountTable) accountRow {
	row := accountRow{workspaceMeta: a.workspaceMeta, Revision: a.Revision, Values: map[string]any{}, Secrets: map[string]bool{}}
	raw := rawAccountValues(a)
	for _, col := range t.Columns {
		if col.Type == "password" {
			row.Secrets[col.ID] = raw[col.ID] != nil && raw[col.ID] != ""
		} else {
			row.Values[col.ID] = raw[col.ID]
		}
	}
	return row
}

// Keep legacy fields synchronized only when they have their original public type.
// Custom passwords never leak through the legacy account API.
func setAccountValues(a *workspaceAccount, t accountTable, values map[string]any) {
	a.Values = values
	a.TableID = t.ID
	a.Label = ""
	a.Username = ""
	a.Password = ""
	a.ProjectID = t.ProjectID
	a.Notes = ""
	a.URL = ""
	if !isPrimaryAccountTable(t.ID) {
		return
	}
	types := map[string]string{}
	for _, c := range t.Columns {
		types[c.ID] = c.Type
	}
	get := func(id, kind string) string {
		if types[id] != kind {
			return ""
		}
		v, _ := values[id].(string)
		return v
	}
	a.Label = get("label", "text")
	a.Username = get("username", "text")
	a.Password = get("password", "password")
	a.Notes = get("notes", "textarea")
	a.URL = get("url", "url")
}
func (s *Server) listAccountTables(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	tables, e := workspaceList[accountTable](s, c.Request.Context(), "account-table")
	if workspaceError(c, e) {
		return
	}
	found := false
	for _, t := range tables {
		if t.ID == defaultAccountTableID {
			found = true
		}
	}
	if !found {
		tables = append([]accountTable{defaultAccountTable()}, tables...)
	}
	projects, e := workspaceList[workspaceProject](s, c.Request.Context(), "project")
	if workspaceError(c, e) {
		return
	}
	known := map[string]bool{}
	for _, table := range tables {
		known[table.ID] = true
	}
	for _, project := range projects {
		if !known[projectAccountTableID(project.ID)] {
			tables = append(tables, projectAccountTable(project, defaultAccountTable()))
		}
	}
	c.JSON(200, gin.H{"tables": tables})
}

var columnIDPattern = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_-]{0,79}$`)

func emptyCell(v any) bool {
	if v == nil {
		return true
	}
	if s, ok := v.(string); ok {
		return s == ""
	}
	if a, ok := v.([]any); ok {
		return len(a) == 0
	}
	return false
}
func normalizeCell(col accountColumn, v any, convert bool) (any, error) {
	invalid := fmt.Errorf("「%s」的值与列类型或选项不匹配", col.Name)
	if emptyCell(v) {
		return nil, nil
	}
	switch col.Type {
	case "switch":
		if b, ok := v.(bool); ok {
			return b, nil
		}
		if convert {
			if s, ok := v.(string); ok {
				if s == "true" {
					return true, nil
				}
				if s == "false" {
					return false, nil
				}
			}
		}
	case "number":
		if n, ok := v.(float64); ok && !math.IsNaN(n) && !math.IsInf(n, 0) {
			return n, nil
		}
		if convert {
			if s, ok := v.(string); ok {
				if n, e := strconv.ParseFloat(s, 64); e == nil && !math.IsNaN(n) && !math.IsInf(n, 0) {
					return n, nil
				}
			}
		}
	case "multiselect":
		values, ok := v.([]any)
		if !ok && convert {
			if s, yes := v.(string); yes {
				values = []any{s}
				ok = true
			}
		}
		if ok {
			if len(values) > len(col.Options) {
				return nil, invalid
			}
			seen := map[string]bool{}
			for _, v := range values {
				s, ok := v.(string)
				if !ok || !hasOption(col.Options, s) || seen[s] {
					return nil, invalid
				}
				seen[s] = true
			}
			return values, nil
		}
	default:
		value, ok := v.(string)
		if !ok && convert {
			switch n := v.(type) {
			case bool:
				value = strconv.FormatBool(n)
				ok = true
			case float64:
				value = strconv.FormatFloat(n, 'f', -1, 64)
				ok = true
			}
		}
		if !ok || len(value) > 65536 {
			return nil, invalid
		}
		switch col.Type {
		case "text", "textarea", "password", "project":
			return value, nil
		case "select":
			if hasOption(col.Options, value) {
				return value, nil
			}
		case "url":
			u, e := url.Parse(value)
			if e == nil && u.Host != "" && u.User == nil && (u.Scheme == "https" || u.Scheme == "http") {
				return value, nil
			}
		case "date":
			if d, e := time.Parse("2006-01-02", value); e == nil && d.Year() > 0 {
				return value, nil
			}
		case "datetime":
			for _, layout := range []string{"2006-01-02T15:04", "2006-01-02T15:04:05", time.RFC3339} {
				if d, e := time.Parse(layout, value); e == nil && d.Year() > 0 {
					return value, nil
				}
			}
		}
	}
	return nil, invalid
}
func hasOption(options []string, v string) bool {
	for _, o := range options {
		if o == v {
			return true
		}
	}
	return false
}
func validateTable(t *accountTable) error {
	t.Name = strings.TrimSpace(t.Name)
	if t.Name == "" || utf8.RuneCountInString(t.Name) > 120 || len(t.Description) > 4096 {
		return errors.New("请填写表格名称（最多 120 字），说明最多 4 KiB")
	}
	if len(t.Columns) < 1 || len(t.Columns) > 100 {
		return errors.New("每张表需要 1–100 列")
	}
	ids := map[string]bool{}
	visible := 0
	for i := range t.Columns {
		col := &t.Columns[i]
		col.Name = strings.TrimSpace(col.Name)
		if !columnIDPattern.MatchString(col.ID) || ids[col.ID] || col.ID == "__proto__" || col.ID == "constructor" || col.ID == "prototype" {
			return errors.New("列标识无效或重复")
		}
		ids[col.ID] = true
		if col.Name == "" || utf8.RuneCountInString(col.Name) > 80 || col.Width < 120 || col.Width > 600 {
			return errors.New("列名称必填且最多 80 字，宽度应在 120–600 之间")
		}
		if !col.Hidden {
			visible++
		}
		if !hasOption([]string{"text", "textarea", "password", "switch", "number", "date", "datetime", "url", "select", "multiselect", "project"}, col.Type) {
			return errors.New("不支持的列类型")
		}
		if col.Type == "select" || col.Type == "multiselect" {
			if len(col.Options) == 0 || len(col.Options) > 100 {
				return errors.New("选项列需要 1–100 个选项")
			}
			seen := map[string]bool{}
			for _, o := range col.Options {
				if strings.TrimSpace(o) == "" || len(o) > 200 || seen[o] {
					return errors.New("选项不能为空、重复或超过 200 字节")
				}
				seen[o] = true
			}
		} else {
			col.Options = nil
		}
		if col.Type == "password" && !emptyCell(col.Default) {
			return errors.New("密码列不支持默认值")
		}
		v, e := normalizeCell(*col, col.Default, false)
		if e != nil {
			return e
		}
		col.Default = v
	}
	if visible == 0 {
		return errors.New("请至少显示一列")
	}
	return nil
}
func (s *Server) saveAccountTable(c *gin.Context) {
	var input accountTable
	if readJSON(c, &input) != nil {
		writeError(c, 400, "表格格式无效")
		return
	}
	if e := validateTable(&input); e != nil {
		writeError(c, 400, e.Error())
		return
	}
	s.workMu.Lock()
	defer s.workMu.Unlock()
	ctx := c.Request.Context()
	for _, col := range input.Columns {
		if err := s.validateAccountProject(ctx, col, col.Default); err != nil {
			writeError(c, 400, err.Error())
			return
		}
	}
	table := accountTable{workspaceMeta: newWorkspaceMeta(), ProjectID: input.ProjectID}
	if table.ProjectID != "" {
		var project workspaceProject
		if workspaceError(c, s.readWorkspace(ctx, "project", table.ProjectID, &project)) {
			return
		}
	}
	records := []store.WorkspaceRecord{}
	if id := c.Param("id"); id != "" {
		var e error
		table, e = s.accountTable(ctx, id)
		if workspaceError(c, e) {
			return
		}
		if table.Revision != input.Revision {
			writeError(c, 409, "表格已被更新，请重新打开编排面板后重试")
			return
		}
		if table.ProjectID != input.ProjectID {
			writeError(c, 400, "表格所属项目不能更改，请在目标项目新建表格")
			return
		}
		accounts, e := workspaceList[workspaceAccount](s, ctx, "account")
		if workspaceError(c, e) {
			return
		}
		oldColumns := map[string]accountColumn{}
		for _, col := range table.Columns {
			oldColumns[col.ID] = col
		}
		for _, a := range accounts {
			if tableID(a) != id {
				continue
			}
			raw := rawAccountValues(a)
			values := map[string]any{}
			for _, col := range input.Columns {
				v := raw[col.ID]
				old, exists := oldColumns[col.ID]
				if !exists {
					v = col.Default
				}
				if exists && old.Type == "password" && col.Type != "password" && !emptyCell(v) {
					writeError(c, 400, "已有密码的列不能转换为公开类型，请先清空密码或新增列")
					return
				}
				normalized, err := normalizeCell(col, v, true)
				if err != nil || col.Required && emptyCell(normalized) {
					writeError(c, 400, fmt.Sprintf("「%s」有记录无法转换或缺少必填值；请先整理该列，原数据未更改", col.Name))
					return
				}
				values[col.ID] = normalized
				if err := s.validateAccountProject(ctx, col, normalized); err != nil {
					writeError(c, 400, err.Error())
					return
				}
			}
			next := input
			next.ID = id
			setAccountValues(&a, next, values)
			a.Revision++
			a.UpdatedAt = time.Now().Unix()
			r, e := s.encodeWorkspace("account", a.ID, a)
			if workspaceError(c, e) {
				return
			}
			records = append(records, r)
		}
	}
	table.Name = input.Name
	table.Description = input.Description
	table.Columns = input.Columns
	table.Revision++
	table.UpdatedAt = time.Now().Unix()
	r, e := s.encodeWorkspace("account-table", table.ID, table)
	if workspaceError(c, e) {
		return
	}
	records = append(records, r)
	if !workspaceError(c, s.store.SaveWorkspaceRecords(ctx, records)) {
		c.JSON(200, table)
	}
}
func (s *Server) listAccountRows(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	table, e := s.accountTable(c.Request.Context(), c.Param("id"))
	if workspaceError(c, e) {
		return
	}
	accounts, e := workspaceList[workspaceAccount](s, c.Request.Context(), "account")
	if workspaceError(c, e) {
		return
	}
	rows := []accountRow{}
	for _, a := range accounts {
		if tableID(a) == table.ID {
			rows = append(rows, accountAsRow(a, table))
		}
	}
	c.JSON(200, gin.H{"table": table, "rows": rows})
}
func (s *Server) readAccountRow(c *gin.Context, t accountTable) (workspaceAccount, bool) {
	var a workspaceAccount
	if workspaceError(c, s.readWorkspace(c.Request.Context(), "account", c.Param("rowId"), &a)) {
		return a, false
	}
	if tableID(a) != t.ID {
		writeError(c, 404, "记录不存在")
		return a, false
	}
	return a, true
}
func (s *Server) saveAccountRow(c *gin.Context) {
	var input struct {
		Revision      int            `json:"revision"`
		TableRevision int            `json:"tableRevision"`
		Values        map[string]any `json:"values"`
	}
	if readJSON(c, &input) != nil || input.Values == nil {
		writeError(c, 400, "记录格式无效")
		return
	}
	s.workMu.Lock()
	defer s.workMu.Unlock()
	ctx := c.Request.Context()
	table, e := s.accountTable(ctx, c.Param("id"))
	if workspaceError(c, e) {
		return
	}
	if table.Revision != input.TableRevision {
		writeError(c, 409, "列配置已更新，请刷新后重试")
		return
	}
	a := workspaceAccount{workspaceMeta: newWorkspaceMeta(), TableID: table.ID}
	values := map[string]any{}
	if c.Param("rowId") != "" {
		var ok bool
		a, ok = s.readAccountRow(c, table)
		if !ok {
			return
		}
		if input.Revision != a.Revision {
			writeError(c, 409, "这条记录已被更新，请刷新后重试")
			return
		}
		values = rawAccountValues(a)
	} else {
		for _, col := range table.Columns {
			values[col.ID] = col.Default
			if isPrimaryAccountTable(table.ID) && col.ID == "createdAt" && col.Type == "datetime" && col.Default == nil {
				values[col.ID] = time.Now().UTC().Format("2006-01-02T15:04:05")
			}
		}
	}
	columns := map[string]accountColumn{}
	for _, col := range table.Columns {
		columns[col.ID] = col
	}
	for k, v := range input.Values {
		col, ok := columns[k]
		if !ok {
			writeError(c, 400, "列已不存在，请刷新表格")
			return
		}
		normalized, e := normalizeCell(col, v, false)
		if e != nil {
			writeError(c, 400, e.Error())
			return
		}
		values[k] = normalized
	}
	clean := map[string]any{}
	for _, col := range table.Columns {
		v, err := normalizeCell(col, values[col.ID], false)
		if err != nil {
			writeError(c, 400, err.Error())
			return
		}
		if col.Required && emptyCell(v) {
			writeError(c, 400, "请填写「"+col.Name+"」")
			return
		}
		if col.Type == "project" && !emptyCell(v) {
			if err := s.validateAccountProject(ctx, col, v); err != nil {
				writeError(c, 400, err.Error())
				return
			}
		}
		clean[col.ID] = v
	}
	setAccountValues(&a, table, clean)
	a.Revision++
	a.UpdatedAt = time.Now().Unix()
	if !workspaceError(c, s.saveWorkspace(ctx, "account", a.ID, a)) {
		c.JSON(200, accountAsRow(a, table))
	}
}

func (s *Server) validateAccountProject(ctx context.Context, col accountColumn, value any) error {
	if col.Type != "project" || emptyCell(value) {
		return nil
	}
	id, ok := value.(string)
	var project workspaceProject
	if !ok || s.readWorkspace(ctx, "project", id, &project) != nil {
		return fmt.Errorf("「%s」引用的项目不存在，请重新选择", col.Name)
	}
	return nil
}
func (s *Server) revealAccountCell(c *gin.Context) {
	var input struct {
		ColumnID string `json:"columnId"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "列无效")
		return
	}
	s.workMu.Lock()
	defer s.workMu.Unlock()
	table, e := s.accountTable(c.Request.Context(), c.Param("id"))
	if workspaceError(c, e) {
		return
	}
	a, ok := s.readAccountRow(c, table)
	if !ok {
		return
	}
	for _, col := range table.Columns {
		if col.ID == input.ColumnID && col.Type == "password" {
			c.JSON(200, gin.H{"value": rawAccountValues(a)[col.ID]})
			return
		}
	}
	writeError(c, 400, "请选择密码列")
}
func (s *Server) deleteAccountRow(c *gin.Context) {
	var input struct {
		Revision int `json:"revision"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "请求无效")
		return
	}
	s.workMu.Lock()
	defer s.workMu.Unlock()
	table, e := s.accountTable(c.Request.Context(), c.Param("id"))
	if workspaceError(c, e) {
		return
	}
	a, ok := s.readAccountRow(c, table)
	if !ok {
		return
	}
	if a.Revision != input.Revision {
		writeError(c, 409, "记录已更新，请刷新后重试")
		return
	}
	if !workspaceError(c, s.store.DeleteWorkspaceRecord(c.Request.Context(), "account", a.ID)) {
		c.Status(204)
	}
}
func (s *Server) deleteAccountTable(c *gin.Context) {
	if isPrimaryAccountTable(c.Param("id")) {
		writeError(c, 400, "项目基础表可以修改列或删除记录，但不能单独删除此表")
		return
	}
	var input struct {
		Revision int `json:"revision"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "请求无效")
		return
	}
	s.workMu.Lock()
	defer s.workMu.Unlock()
	ctx := c.Request.Context()
	table, e := s.accountTable(ctx, c.Param("id"))
	if workspaceError(c, e) {
		return
	}
	if input.Revision != table.Revision {
		writeError(c, 409, "表格已更新，请刷新后重试")
		return
	}
	accounts, e := workspaceList[workspaceAccount](s, ctx, "account")
	if workspaceError(c, e) {
		return
	}
	records := []store.WorkspaceRecord{{Kind: "account-table", ID: table.ID}}
	for _, a := range accounts {
		if tableID(a) == table.ID {
			records = append(records, store.WorkspaceRecord{Kind: "account", ID: a.ID})
		}
	}
	if !workspaceError(c, s.store.DeleteWorkspaceRecords(ctx, records)) {
		c.Status(204)
	}
}

// The original CSV/JSON API uses the destination project's independent schema.
func (s *Server) prepareLegacyAccount(ctx context.Context, a *workspaceAccount) error {
	table, e := s.accountTable(ctx, projectAccountTableID(a.ProjectID))
	if e != nil {
		return e
	}
	return prepareLegacyAccountWithTable(a, table)
}

func prepareLegacyAccountWithTable(a *workspaceAccount, table accountTable) error {
	original := a.Values
	a.Values = nil
	raw := rawAccountValues(*a)
	values := map[string]any{}
	legacyTypes := map[string]string{"label": "text", "projectId": "project", "username": "text", "password": "password", "url": "url", "notes": "textarea", "createdAt": "datetime"}
	for _, col := range table.Columns {
		v, ok := raw[col.ID]
		// An old form cannot edit a retyped field. Preserve its current value,
		// including secrets that the legacy list deliberately does not return.
		if kind, legacy := legacyTypes[col.ID]; legacy && col.Type != kind {
			if current, exists := original[col.ID]; exists {
				v, ok = current, true
			}
		}
		if !ok {
			v, ok = original[col.ID]
			if !ok {
				v = col.Default
			}
		}
		normalized, err := normalizeCell(col, v, true)
		if err != nil {
			return err
		}
		if col.Required && emptyCell(normalized) {
			return fmt.Errorf("请填写「%s」；可在表格中新增记录", col.Name)
		}
		values[col.ID] = normalized
	}
	setAccountValues(a, table, values)
	return nil
}

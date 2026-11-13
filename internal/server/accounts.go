package server

import (
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"service-vault/internal/store"
)

func (s *Server) listAccounts(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	items, e := workspaceList[workspaceAccount](s, c.Request.Context(), "account")
	if workspaceError(c, e) {
		return
	}
	result := []workspaceAccount{}
	q := strings.ToLower(strings.TrimSpace(c.Query("q")))
	tables := map[string]accountTable{}
	for _, item := range items {
		if !isPrimaryAccountTable(tableID(item)) {
			continue
		}
		table, ok := tables[tableID(item)]
		if !ok {
			table, e = s.accountTable(c.Request.Context(), tableID(item))
			if workspaceError(c, e) {
				return
			}
			tables[table.ID] = table
		}
		setAccountValues(&item, table, rawAccountValues(item))
		if p := c.Query("projectId"); p != "" && item.ProjectID != p {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(item.Label+" "+item.Username+" "+item.Notes+" "+item.URL), q) {
			continue
		}
		result = append(result, redactAccount(item))
	}
	c.JSON(200, gin.H{"accounts": result})
}

type accountInput struct {
	ProjectID string  `json:"projectId"`
	Label     string  `json:"label"`
	Username  string  `json:"username"`
	Password  *string `json:"password"`
	Notes     string  `json:"notes"`
	URL       string  `json:"url"`
	CreatedAt int64   `json:"createdAt"`
}

func validateAccount(a workspaceAccount) error {
	if a.ProjectID == "" || strings.TrimSpace(a.Label) == "" || utf8.RuneCountInString(a.Label) > 200 {
		return errors.New("请选择项目并填写账号名称（最多 200 字）")
	}
	if len(a.Username) > 4096 || len(a.Password) > 16384 || len(a.Notes) > 65536 || len(a.URL) > 4096 {
		return errors.New("账号、密码、备注或网址过长")
	}
	if a.URL != "" {
		u, e := url.Parse(a.URL)
		if e != nil || u.Host == "" || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") {
			return errors.New("网址必须为不含凭据的 HTTP 或 HTTPS 地址")
		}
	}
	if a.CreatedAt < 0 || a.CreatedAt > time.Now().Add(24*time.Hour).Unix() {
		return errors.New("创建时间无效")
	}
	return nil
}
func (s *Server) saveAccount(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	var input accountInput
	if readJSON(c, &input) != nil {
		writeError(c, 400, "账号格式无效")
		return
	}
	var project workspaceProject
	if workspaceError(c, s.readWorkspace(c.Request.Context(), "project", input.ProjectID, &project)) {
		return
	}
	item := workspaceAccount{workspaceMeta: newWorkspaceMeta()}
	if id := c.Param("id"); id != "" {
		if workspaceError(c, s.readWorkspace(c.Request.Context(), "account", id, &item)) {
			return
		}
		item.UpdatedAt = time.Now().Unix()
		if item.ProjectID != input.ProjectID {
			writeError(c, 400, "各项目的列配置独立，请在目标项目新建记录后再删除原记录")
			return
		}
	}
	item.ProjectID = input.ProjectID
	item.Label = strings.TrimSpace(input.Label)
	item.Username = input.Username
	item.Notes = input.Notes
	item.URL = strings.TrimSpace(input.URL)
	if input.Password != nil {
		item.Password = *input.Password
	}
	if input.CreatedAt != 0 {
		item.CreatedAt = input.CreatedAt
	}
	if e := validateAccount(item); e != nil {
		writeError(c, 400, e.Error())
		return
	}
	if !isPrimaryAccountTable(tableID(item)) {
		writeError(c, 400, "请在所属表格中编辑这条记录")
		return
	}
	if e := s.prepareLegacyAccount(c.Request.Context(), &item); e != nil {
		writeError(c, 400, e.Error())
		return
	}
	item.Revision++
	if !workspaceError(c, s.saveWorkspace(c.Request.Context(), "account", item.ID, item)) {
		c.JSON(200, redactAccount(item))
	}
}
func (s *Server) revealAccount(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	var item workspaceAccount
	if !workspaceError(c, s.readWorkspace(c.Request.Context(), "account", c.Param("id"), &item)) {
		table, e := s.accountTable(c.Request.Context(), tableID(item))
		if workspaceError(c, e) {
			return
		}
		setAccountValues(&item, table, rawAccountValues(item))
		c.JSON(200, gin.H{"username": item.Username, "password": item.Password})
	}
}
func (s *Server) deleteAccount(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	if !workspaceError(c, s.store.DeleteWorkspaceRecord(c.Request.Context(), "account", c.Param("id"))) {
		c.Status(204)
	}
}

type importAccount struct {
	Project   string `json:"project"`
	Label     string `json:"label"`
	Username  string `json:"username"`
	Password  string `json:"password"`
	Notes     string `json:"notes"`
	URL       string `json:"url"`
	CreatedAt string `json:"createdAt"`
}

func parseAccountsImport(format, content string) ([]importAccount, error) {
	content = strings.TrimPrefix(content, "\ufeff")
	if format == "json" {
		var raw []map[string]json.RawMessage
		if json.Unmarshal([]byte(content), &raw) != nil {
			return nil, errors.New("JSON 必须是账号对象数组")
		}
		rows := []importAccount{}
		for _, r := range raw {
			var item importAccount
			get := func(key string) string {
				var v string
				if json.Unmarshal(r[key], &v) == nil {
					return v
				}
				return string(r[key])
			}
			item.Project = get("project")
			item.Label = get("label")
			item.Username = get("username")
			item.Password = get("password")
			item.Notes = get("notes")
			item.URL = get("url")
			item.CreatedAt = get("createdAt")
			rows = append(rows, item)
		}
		return rows, nil
	}
	if format != "csv" {
		return nil, errors.New("仅支持 CSV 或 JSON 文件")
	}
	reader := csv.NewReader(strings.NewReader(content))
	reader.FieldsPerRecord = -1
	first, err := reader.Read()
	if err == io.EOF {
		return nil, errors.New("CSV 内容为空，请添加账号数据")
	}
	if err != nil {
		return nil, fmt.Errorf("CSV 格式错误：%v", err)
	}
	aliases := map[string]string{
		"项目": "project", "项目名称": "project", "project": "project",
		"名称": "label", "账号名称": "label", "label": "label",
		"账号": "username", "用户名": "username", "username": "username",
		"密码": "password", "password": "password", "备注": "notes", "notes": "notes",
		"网址": "url", "url": "url", "创建时间": "createdAt", "createdat": "createdAt", "created_at": "createdAt",
	}
	header := make([]string, len(first))
	seen := map[string]bool{}
	recognized, duplicate := 0, false
	for i, h := range first {
		header[i] = strings.TrimSpace(h)
		if a, ok := aliases[strings.ToLower(header[i])]; ok {
			header[i] = a
			recognized++
			duplicate = duplicate || seen[a]
			seen[a] = true
		}
	}
	// Detect column names without treating a single header-like data value as a header.
	hasHeader := recognized == len(first) || (seen["label"] && recognized >= 2)
	if hasHeader {
		if !seen["label"] {
			return nil, errors.New("CSV 表头必须包含名称（label）列")
		}
		if duplicate {
			return nil, errors.New("CSV 表头包含重复字段，请检查列名")
		}
	} else {
		if len(first) != 7 {
			return nil, errors.New("无表头 CSV 必须按项目、名称、账号、密码、备注、网址、创建时间的顺序提供 7 列；其他列顺序请添加表头")
		}
		header = []string{"project", "label", "username", "password", "notes", "url", "createdAt"}
		// Re-read the first record as data, preserving quoted fields and credential whitespace.
		reader = csv.NewReader(strings.NewReader(content))
		reader.FieldsPerRecord = -1
	}
	rows := []importAccount{}
	for {
		fields, e := reader.Read()
		if e == io.EOF {
			break
		}
		if e != nil {
			return nil, fmt.Errorf("CSV 格式错误：%v", e)
		}
		if len(fields) != len(header) {
			line, _ := reader.FieldPos(0)
			return nil, fmt.Errorf("CSV 第 %d 行应为 %d 列，实际为 %d 列", line, len(header), len(fields))
		}
		m := map[string]string{}
		for i, v := range fields {
			m[header[i]] = v
		}
		rows = append(rows, importAccount{Project: m["project"], Label: m["label"], Username: m["username"], Password: m["password"], Notes: m["notes"], URL: m["url"], CreatedAt: m["createdAt"]})
		if len(rows) > 5000 {
			return nil, errors.New("每次最多导入 5000 条账号")
		}
	}
	if len(rows) == 0 {
		return nil, errors.New("CSV 只有表头，请添加至少一条账号数据")
	}
	return rows, nil
}
func importTime(value string) (int64, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Now().Unix(), nil
	}
	if n, e := strconv.ParseInt(value, 10, 64); e == nil {
		return n, nil
	}
	for _, layout := range []string{time.RFC3339, "2006-01-02 15:04:05", "2006-01-02 15:04", "2006-01-02", "2006/01/02 15:04:05", "2006/01/02 15:04", "2006/01/02"} {
		if date, e := time.Parse(layout, value); e == nil {
			return date.Unix(), nil
		}
	}
	return 0, errors.New("创建时间请使用 Unix 秒、ISO 8601、YYYY-MM-DD 或 YYYY/MM/DD；日期后可加 HH:mm 或 HH:mm:ss（无时区时按 UTC）")
}
func (s *Server) importAccounts(c *gin.Context) {
	var input struct {
		Format         string `json:"format"`
		Content        string `json:"content"`
		Commit         bool   `json:"commit"`
		ProjectID      string `json:"projectId"`
		SkipDuplicates bool   `json:"skipDuplicates"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "导入请求无效，文件最多 2 MiB")
		return
	}
	rows, e := parseAccountsImport(input.Format, input.Content)
	if e != nil {
		writeError(c, 400, e.Error())
		return
	}
	if len(rows) == 0 || len(rows) > 5000 {
		writeError(c, 400, "文件必须包含 1–5000 条账号")
		return
	}
	s.workMu.Lock()
	defer s.workMu.Unlock()
	projects, e := workspaceList[workspaceProject](s, c.Request.Context(), "project")
	if workspaceError(c, e) {
		return
	}
	existing, e := workspaceList[workspaceAccount](s, c.Request.Context(), "account")
	if workspaceError(c, e) {
		return
	}
	names := map[string]workspaceProject{}
	for _, p := range projects {
		names[p.Name] = p
	}
	seen := map[string]bool{}
	key := func(a workspaceAccount) string { return a.ProjectID + "\x00" + a.Label + "\x00" + a.Username }
	for _, a := range existing {
		if !isPrimaryAccountTable(tableID(a)) {
			continue
		}
		seen[key(a)] = true
	}
	records := []store.WorkspaceRecord{}
	preview := []workspaceAccount{}
	issues := []string{}
	skipped := 0
	newProjects := 0
	projectTables := map[string]accountTable{}
	for i, row := range rows {
		var project workspaceProject
		if input.ProjectID != "" {
			for _, p := range projects {
				if p.ID == input.ProjectID {
					project = p
					break
				}
			}
		} else {
			project = names[strings.TrimSpace(row.Project)]
			if project.ID == "" && strings.TrimSpace(row.Project) != "" {
				project = workspaceProject{workspaceMeta: newWorkspaceMeta(), Name: strings.TrimSpace(row.Project)}
				if utf8.RuneCountInString(project.Name) > 120 {
					issues = append(issues, fmt.Sprintf("第 %d 条：项目名称过长", i+1))
					continue
				}
				names[project.Name] = project
				r, e := s.encodeWorkspace("project", project.ID, project)
				if workspaceError(c, e) {
					return
				}
				records = append(records, r)
				table := projectAccountTable(project, defaultAccountTable())
				projectTables[project.ID] = table
				r, e = s.encodeWorkspace("account-table", table.ID, table)
				if workspaceError(c, e) {
					return
				}
				records = append(records, r)
				newProjects++
			}
		}
		item := workspaceAccount{workspaceMeta: newWorkspaceMeta(), ProjectID: project.ID, Label: strings.TrimSpace(row.Label), Username: row.Username, Password: row.Password, Notes: row.Notes, URL: strings.TrimSpace(row.URL)}
		item.CreatedAt, e = importTime(row.CreatedAt)
		if e == nil {
			e = validateAccount(item)
		}
		if e != nil {
			issues = append(issues, fmt.Sprintf("第 %d 条：%s", i+1, e.Error()))
			continue
		}
		table, ok := projectTables[project.ID]
		if !ok {
			table, e = s.accountTable(c.Request.Context(), projectAccountTableID(project.ID))
			if workspaceError(c, e) {
				return
			}
			projectTables[project.ID] = table
		}
		if e = prepareLegacyAccountWithTable(&item, table); e != nil {
			issues = append(issues, fmt.Sprintf("第 %d 条：%s", i+1, e.Error()))
			continue
		}
		if input.SkipDuplicates && seen[key(item)] {
			skipped++
			continue
		}
		seen[key(item)] = true
		r, e := s.encodeWorkspace("account", item.ID, item)
		if workspaceError(c, e) {
			return
		}
		records = append(records, r)
		preview = append(preview, redactAccount(item))
	}
	if len(issues) > 0 {
		c.JSON(400, gin.H{"error": "导入未执行，请修正以下行后重试", "issues": issues})
		return
	}
	if input.Commit {
		if workspaceError(c, s.store.SaveWorkspaceRecords(c.Request.Context(), records)) {
			return
		}
	}
	c.JSON(200, gin.H{"committed": input.Commit, "imported": len(preview), "skipped": skipped, "newProjects": newProjects, "accounts": preview})
}

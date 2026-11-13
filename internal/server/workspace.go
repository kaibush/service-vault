package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"service-vault/internal/store"
	"service-vault/internal/vaultcrypto"
)

type workspaceMeta struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt int64  `json:"updatedAt"`
}
type workspaceProject struct {
	workspaceMeta
	Name      string `json:"name"`
	Directory string `json:"directory"`
	Notes     string `json:"notes"`
}
type workspaceProvider struct {
	workspaceMeta
	Name          string `json:"name"`
	BaseURL       string `json:"baseUrl"`
	Model         string `json:"model"`
	APIKey        string `json:"apiKey,omitempty"`
	KeyConfigured bool   `json:"keyConfigured"`
}
type workspaceAccount struct {
	workspaceMeta
	TableID            string         `json:"tableId,omitempty"`
	Values             map[string]any `json:"values,omitempty"`
	Revision           int            `json:"revision"`
	ProjectID          string         `json:"projectId"`
	Label              string         `json:"label"`
	Username           string         `json:"username"`
	Password           string         `json:"password,omitempty"`
	Notes              string         `json:"notes"`
	URL                string         `json:"url"`
	PasswordConfigured bool           `json:"passwordConfigured"`
}

func newWorkspaceMeta() workspaceMeta {
	id, _ := vaultcrypto.RandomHex(16)
	now := time.Now().Unix()
	return workspaceMeta{ID: id, CreatedAt: now, UpdatedAt: now}
}
func (s *Server) encodeWorkspace(kind, id string, value any) (store.WorkspaceRecord, error) {
	data, err := json.Marshal(value)
	if err != nil {
		return store.WorkspaceRecord{}, err
	}
	data, err = s.cipher.Encrypt(data, "workspace:"+kind+":"+id)
	return store.WorkspaceRecord{Kind: kind, ID: id, Data: data}, err
}
func (s *Server) saveWorkspace(ctx context.Context, kind, id string, value any) error {
	if session, ok := value.(workSession); ok && kind == "session" {
		boundTranscript(&session)
		full, err := s.encodeWorkspace(kind, id, session)
		if err != nil {
			return err
		}
		session.Messages = nil
		summary, err := s.encodeWorkspace("session-summary", id, session)
		if err != nil {
			return err
		}
		return s.store.SaveWorkspaceRecords(ctx, []store.WorkspaceRecord{full, summary})
	}
	r, err := s.encodeWorkspace(kind, id, value)
	if err != nil {
		return err
	}
	return s.store.SaveWorkspaceRecords(ctx, []store.WorkspaceRecord{r})
}
func (s *Server) readWorkspace(ctx context.Context, kind, id string, target any) error {
	r, err := s.store.WorkspaceRecord(ctx, kind, id)
	if err != nil {
		return err
	}
	data, err := s.cipher.Decrypt(r.Data, "workspace:"+kind+":"+id)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, target)
}
func workspaceList[T any](s *Server, ctx context.Context, kind string) ([]T, error) {
	records, err := s.store.WorkspaceRecords(ctx, kind)
	if err != nil {
		return nil, err
	}
	result := []T{}
	for _, r := range records {
		var item T
		data, e := s.cipher.Decrypt(r.Data, "workspace:"+kind+":"+r.ID)
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal(data, &item); e != nil {
			return nil, e
		}
		result = append(result, item)
	}
	return result, nil
}
func workspaceError(c *gin.Context, err error) bool {
	if err == nil {
		return false
	}
	if isNotFound(err) {
		writeError(c, 404, "记录不存在")
	} else {
		writeError(c, 500, "无法读取或保存工作空间数据")
	}
	return true
}
func redactProvider(p workspaceProvider) workspaceProvider {
	p.KeyConfigured = p.APIKey != ""
	p.APIKey = ""
	return p
}
func redactAccount(a workspaceAccount) workspaceAccount {
	a.Values = nil
	a.PasswordConfigured = a.Password != ""
	a.Password = ""
	return a
}

func (s *Server) listProjects(c *gin.Context) {
	v, e := workspaceList[workspaceProject](s, c.Request.Context(), "project")
	if !workspaceError(c, e) {
		c.JSON(200, gin.H{"projects": v})
	}
}
func (s *Server) saveProject(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	var input struct {
		Name      string `json:"name"`
		Directory string `json:"directory"`
		Notes     string `json:"notes"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "项目格式无效")
		return
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Name == "" || utf8.RuneCountInString(input.Name) > 120 || len(input.Notes) > 65536 {
		writeError(c, 400, "项目名称必填且最多 120 字，备注最多 64 KiB")
		return
	}
	p := workspaceProject{workspaceMeta: newWorkspaceMeta()}
	if id := c.Param("id"); id != "" {
		if workspaceError(c, s.readWorkspace(c.Request.Context(), "project", id, &p)) {
			return
		}
		p.UpdatedAt = time.Now().Unix()
	}
	if currentUser(c).Role != "admin" && input.Directory != p.Directory {
		writeError(c, 403, "只有管理员可以修改本机项目目录")
		return
	}
	if input.Directory != "" && input.Directory != p.Directory {
		response, e := s.runnerRequest(c.Request.Context(), "GET", "/directories?path="+url.QueryEscape(input.Directory), nil)
		if e != nil {
			writeError(c, 503, e.Error())
			return
		}
		defer response.Body.Close()
		var result struct {
			Path  string `json:"path"`
			Error string `json:"error"`
		}
		_ = json.NewDecoder(response.Body).Decode(&result)
		if response.StatusCode != 200 {
			writeError(c, 400, result.Error)
			return
		}
		input.Directory = result.Path
	}
	p.Name = input.Name
	p.Directory = input.Directory
	p.Notes = input.Notes
	record, err := s.encodeWorkspace("project", p.ID, p)
	if workspaceError(c, err) {
		return
	}
	records := []store.WorkspaceRecord{record}
	if c.Param("id") == "" {
		table := projectAccountTable(p, defaultAccountTable())
		record, err = s.encodeWorkspace("account-table", table.ID, table)
		if workspaceError(c, err) {
			return
		}
		records = append(records, record)
	}
	if !workspaceError(c, s.store.SaveWorkspaceRecords(c.Request.Context(), records)) {
		c.JSON(200, p)
	}
}
func (s *Server) deleteProject(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	id := c.Param("id")
	accounts, e := workspaceList[workspaceAccount](s, c.Request.Context(), "account")
	if workspaceError(c, e) {
		return
	}
	tables, e := workspaceList[accountTable](s, c.Request.Context(), "account-table")
	if workspaceError(c, e) {
		return
	}
	projectColumns := map[string][]string{defaultAccountTableID: {"projectId"}}
	ownedTables := map[string]bool{}
	for _, table := range tables {
		if table.ProjectID == id {
			ownedTables[table.ID] = true
		}
		projectColumns[table.ID] = nil
		for _, col := range table.Columns {
			if col.Type == "project" {
				projectColumns[table.ID] = append(projectColumns[table.ID], col.ID)
				if col.Default == id {
					writeError(c, 409, "请先移除表格中的项目默认值")
					return
				}
			}
		}
	}
	for _, a := range accounts {
		if a.ProjectID == id || ownedTables[tableID(a)] {
			writeError(c, 409, "请先移走或删除此项目下的账号")
			return
		}
		values := rawAccountValues(a)
		for _, colID := range projectColumns[tableID(a)] {
			if values[colID] == id {
				writeError(c, 409, "请先移走或删除表格中引用此项目的记录")
				return
			}
		}
	}
	sessions, e := workspaceList[workSession](s, c.Request.Context(), "session-summary")
	if workspaceError(c, e) {
		return
	}
	for _, session := range sessions {
		if session.ProjectID == id {
			writeError(c, 409, "请先删除此项目的任务会话")
			return
		}
	}
	var project workspaceProject
	if workspaceError(c, s.readWorkspace(c.Request.Context(), "project", id, &project)) {
		return
	}
	records := []store.WorkspaceRecord{{Kind: "project", ID: id}}
	for tableID := range ownedTables {
		records = append(records, store.WorkspaceRecord{Kind: "account-table", ID: tableID})
	}
	if !workspaceError(c, s.store.DeleteWorkspaceRecords(c.Request.Context(), records)) {
		c.Status(204)
	}
}
func (s *Server) listProviders(c *gin.Context) {
	items, e := workspaceList[workspaceProvider](s, c.Request.Context(), "provider")
	if workspaceError(c, e) {
		return
	}
	for i := range items {
		items[i] = redactProvider(items[i])
	}
	c.JSON(200, gin.H{"providers": items})
}
func validProvider(p workspaceProvider) error {
	u, e := url.Parse(p.BaseURL)
	if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || net.ParseIP(u.Hostname()).IsLoopback()))) {
		return errors.New("API 地址须为 HTTPS，或本机 HTTP 地址，不能含密钥、查询参数或片段")
	}
	if strings.TrimSpace(p.Name) == "" || len(p.Name) > 200 || strings.TrimSpace(p.Model) == "" || len(p.Model) > 200 || len(p.APIKey) > 16384 {
		return errors.New("请填写供应商名称和模型，检查字段长度")
	}
	return nil
}
func (s *Server) saveProvider(c *gin.Context) {
	var input struct {
		Name    string `json:"name"`
		BaseURL string `json:"baseUrl"`
		Model   string `json:"model"`
		APIKey  string `json:"apiKey"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "供应商配置格式无效")
		return
	}
	p := workspaceProvider{workspaceMeta: newWorkspaceMeta()}
	if id := c.Param("id"); id != "" {
		if workspaceError(c, s.readWorkspace(c.Request.Context(), "provider", id, &p)) {
			return
		}
		p.UpdatedAt = time.Now().Unix()
	}
	p.Name = strings.TrimSpace(input.Name)
	p.Model = strings.TrimSpace(input.Model)
	p.BaseURL = strings.TrimRight(strings.TrimSpace(input.BaseURL), "/")
	if input.APIKey != "" {
		p.APIKey = strings.TrimSpace(input.APIKey)
	}
	if e := validProvider(p); e != nil {
		writeError(c, 400, e.Error())
		return
	}
	if !workspaceError(c, s.saveWorkspace(c.Request.Context(), "provider", p.ID, p)) {
		c.JSON(200, redactProvider(p))
	}
}
func (s *Server) deleteProvider(c *gin.Context) {
	if !workspaceError(c, s.store.DeleteWorkspaceRecord(c.Request.Context(), "provider", c.Param("id"))) {
		c.Status(204)
	}
}
func (s *Server) testProvider(c *gin.Context) {
	var p workspaceProvider
	if workspaceError(c, s.readWorkspace(c.Request.Context(), "provider", c.Param("id"), &p)) {
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", p.BaseURL+"/models", nil)
	if p.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+p.APIKey)
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, e := client.Do(req)
	if e != nil {
		writeError(c, 502, "无法连接供应商，请检查 API 地址与网络")
		return
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		writeError(c, 502, fmt.Sprintf("模型列表接口返回 %d，请检查地址与密钥", response.StatusCode))
		return
	}
	var data struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if json.NewDecoder(io.LimitReader(response.Body, 2<<20)).Decode(&data) != nil {
		writeError(c, 502, "供应商模型列表格式不正确")
		return
	}
	models := []string{}
	for _, m := range data.Data {
		models = append(models, m.ID)
	}
	c.JSON(200, gin.H{"models": models, "message": "模型列表连接成功；实际任务通过 Responses API 执行。"})
}
func (s *Server) runnerRequest(ctx context.Context, method, path string, value any) (*http.Response, error) {
	socket := os.Getenv("VAULT_RUNNER_SOCKET")
	if socket == "" {
		socket = "/run/vault-runner/codex.sock"
	}
	var body io.Reader
	if value != nil {
		data, e := json.Marshal(value)
		if e != nil {
			return nil, e
		}
		body = bytes.NewReader(data)
	}
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 3 * time.Second}).DialContext(ctx, "unix", socket)
	}, DisableKeepAlives: true}
	req, e := http.NewRequestWithContext(ctx, method, "http://runner"+path, body)
	if e != nil {
		return nil, e
	}
	req.Header.Set("Content-Type", "application/json")
	response, e := (&http.Client{Transport: transport}).Do(req)
	if e != nil {
		transport.CloseIdleConnections()
		return nil, errors.New("本机 Codex 执行器未连接，请启动 service-vault-runner")
	}
	return response, nil
}
func (s *Server) runnerInfo(c *gin.Context) {
	path := "/health"
	if c.FullPath() == "/api/workbench/directories" {
		path = "/directories?path=" + url.QueryEscape(c.Query("path"))
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	response, e := s.runnerRequest(ctx, "GET", path, nil)
	if e != nil {
		writeError(c, 503, e.Error())
		return
	}
	defer response.Body.Close()
	c.DataFromReader(response.StatusCode, -1, "application/json", io.LimitReader(response.Body, 1<<20), nil)
}

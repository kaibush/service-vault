package server

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"service-vault/internal/runner"
)

type workEvent struct {
	ID     string `json:"id"`
	Type   string `json:"type"`
	Text   string `json:"text"`
	Status string `json:"status"`
}
type workMessage struct {
	ID        string      `json:"id"`
	Role      string      `json:"role"`
	Text      string      `json:"text"`
	CreatedAt int64       `json:"createdAt"`
	Events    []workEvent `json:"events"`
}
type workSession struct {
	workspaceMeta
	ProjectID  string        `json:"projectId"`
	ProviderID string        `json:"providerId"`
	Model      string        `json:"model"`
	Title      string        `json:"title"`
	Sandbox    string        `json:"sandbox"`
	ThreadID   string        `json:"threadId"`
	Status     string        `json:"status"`
	Error      string        `json:"error"`
	Messages   []workMessage `json:"messages,omitempty"`
}

func (s *Server) recoverWorkspace() error {
	items, e := workspaceList[workSession](s, context.Background(), "session-summary")
	if e != nil {
		return e
	}
	for _, item := range items {
		if item.Status == "running" || item.Status == "cancelling" {
			if e = s.readWorkspace(context.Background(), "session", item.ID, &item); e != nil {
				return e
			}
			item.Status = "interrupted"
			item.Error = "服务重启中断了任务，请发送新消息继续。"
			if e = s.saveWorkspace(context.Background(), "session", item.ID, item); e != nil {
				return e
			}
		}
	}
	return nil
}
func (s *Server) listWorkSessions(c *gin.Context) {
	items, e := workspaceList[workSession](s, c.Request.Context(), "session-summary")
	if workspaceError(c, e) {
		return
	}
	result := []workSession{}
	for _, item := range items {
		if p := c.Query("projectId"); p != "" && item.ProjectID != p {
			continue
		}
		item.Messages = nil
		result = append(result, item)
	}
	c.JSON(200, gin.H{"sessions": result})
}
func (s *Server) getWorkSession(c *gin.Context) {
	var item workSession
	if !workspaceError(c, s.readWorkspace(c.Request.Context(), "session", c.Param("id"), &item)) {
		c.JSON(200, item)
	}
}
func (s *Server) createWorkSession(c *gin.Context) {
	var input struct {
		ProjectID  string `json:"projectId"`
		ProviderID string `json:"providerId"`
		Model      string `json:"model"`
		Title      string `json:"title"`
		Sandbox    string `json:"sandbox"`
	}
	if readJSON(c, &input) != nil {
		writeError(c, 400, "会话配置无效")
		return
	}
	var project workspaceProject
	if workspaceError(c, s.readWorkspace(c.Request.Context(), "project", input.ProjectID, &project)) {
		return
	}
	if project.Directory == "" {
		writeError(c, 400, "请先为项目选择本机目录")
		return
	}
	if input.ProviderID == "" {
		input.ProviderID = "local"
	}
	if input.ProviderID != "local" {
		var provider workspaceProvider
		if workspaceError(c, s.readWorkspace(c.Request.Context(), "provider", input.ProviderID, &provider)) {
			return
		}
		if input.Model == "" {
			input.Model = provider.Model
		}
	}
	if input.Sandbox != "read-only" && input.Sandbox != "workspace-write" {
		writeError(c, 400, "请选择只读分析或允许修改项目")
		return
	}
	if len(input.Model) > 200 || len(input.Title) > 400 {
		writeError(c, 400, "模型或标题过长")
		return
	}
	if input.Title == "" {
		input.Title = "新的项目任务"
	}
	item := workSession{workspaceMeta: newWorkspaceMeta(), ProjectID: project.ID, ProviderID: input.ProviderID, Model: input.Model, Title: input.Title, Sandbox: input.Sandbox, Status: "idle", Messages: []workMessage{}}
	if !workspaceError(c, s.saveWorkspace(c.Request.Context(), "session", item.ID, item)) {
		c.JSON(201, item)
	}
}
func (s *Server) deleteWorkSession(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	if _, ok := s.workRuns[c.Param("id")]; ok {
		writeError(c, 409, "请先停止正在执行的任务")
		return
	}
	if !workspaceError(c, s.store.DeleteWorkspaceSession(c.Request.Context(), c.Param("id"))) {
		c.Status(204)
	}
}
func (s *Server) cancelWorkSession(c *gin.Context) {
	s.workMu.Lock()
	defer s.workMu.Unlock()
	cancel, ok := s.workRuns[c.Param("id")]
	if !ok {
		writeError(c, 409, "此会话没有正在执行的任务")
		return
	}
	cancel()
	c.JSON(202, gin.H{"message": "已请求停止任务"})
}
func (s *Server) sendWorkMessage(c *gin.Context) {
	var input struct {
		Text string `json:"text"`
	}
	if readJSON(c, &input) != nil || strings.TrimSpace(input.Text) == "" || len(input.Text) > 65536 {
		writeError(c, 400, "任务内容必填且最多 64 KiB")
		return
	}
	s.workMu.Lock()
	defer s.workMu.Unlock()
	id := c.Param("id")
	if _, ok := s.workRuns[id]; ok {
		writeError(c, 409, "当前任务仍在执行，请等待完成或停止后再发送")
		return
	}
	var session workSession
	if workspaceError(c, s.readWorkspace(c.Request.Context(), "session", id, &session)) {
		return
	}
	var project workspaceProject
	if workspaceError(c, s.readWorkspace(c.Request.Context(), "project", session.ProjectID, &project)) {
		return
	}
	if project.Directory == "" {
		writeError(c, 400, "项目未配置本机目录")
		return
	}
	if _, ok := s.workProjects[project.Directory]; ok {
		writeError(c, 409, "该项目已有执行中的任务，请完成或停止后再发送")
		return
	}
	request := runner.Request{Directory: project.Directory, Prompt: input.Text, ThreadID: session.ThreadID, Model: session.Model, Sandbox: session.Sandbox}
	if session.ProviderID != "local" {
		var provider workspaceProvider
		if workspaceError(c, s.readWorkspace(c.Request.Context(), "provider", session.ProviderID, &provider)) {
			return
		}
		request.BaseURL = provider.BaseURL
		request.APIKey = provider.APIKey
	}
	if len(session.Messages) >= 200 {
		writeError(c, 400, "当前会话已达到 100 轮，请创建新会话")
		return
	}
	meta := newWorkspaceMeta()
	session.Messages = append(session.Messages, workMessage{ID: meta.ID, Role: "user", Text: input.Text, CreatedAt: meta.CreatedAt, Events: []workEvent{}})
	meta = newWorkspaceMeta()
	session.Messages = append(session.Messages, workMessage{ID: meta.ID, Role: "assistant", CreatedAt: meta.CreatedAt, Events: []workEvent{}})
	if len(session.Messages) == 2 {
		runes := []rune(input.Text)
		if len(runes) > 40 {
			runes = runes[:40]
		}
		session.Title = string(runes)
	}
	session.Status = "running"
	session.Error = ""
	session.UpdatedAt = time.Now().Unix()
	if workspaceError(c, s.saveWorkspace(c.Request.Context(), "session", id, session)) {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Minute)
	s.workRuns[id] = cancel
	s.workProjects[project.Directory] = id
	s.workWG.Add(1)
	go s.runWork(ctx, cancel, session, request)
	c.JSON(202, session)
}
func clipText(value string, max int) string {
	r := []rune(value)
	if len(r) > max {
		return string(r[:max]) + "\n…输出已截断"
	}
	return value
}
func (s *Server) runWork(ctx context.Context, cancel context.CancelFunc, session workSession, request runner.Request) {
	defer s.workWG.Done()
	defer cancel()
	outcome := "completed"
	message := ""
	defer func() {
		if value := recover(); value != nil {
			outcome = "failed"
			message = "执行任务时发生内部错误"
		}
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			outcome = "failed"
			message = "任务超过 45 分钟执行时限，已停止。可以发送新消息继续。"
		} else if ctx.Err() != nil {
			outcome = "cancelled"
			message = "任务已停止"
		}
		session.Status = outcome
		session.Error = message
		session.UpdatedAt = time.Now().Unix()
		_ = s.saveWorkspace(context.Background(), "session", session.ID, session)
		s.workMu.Lock()
		delete(s.workRuns, session.ID)
		delete(s.workProjects, request.Directory)
		s.workMu.Unlock()
	}()
	response, err := s.runnerRequest(ctx, "POST", "/run", request)
	if err != nil {
		outcome = "failed"
		message = err.Error()
		return
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		var result struct {
			Error string `json:"error"`
		}
		_ = json.NewDecoder(io.LimitReader(response.Body, 65536)).Decode(&result)
		outcome = "failed"
		message = result.Error
		if message == "" {
			message = fmt.Sprintf("执行器返回 %d", response.StatusCode)
		}
		return
	}
	scanner := bufio.NewScanner(response.Body)
	scanner.Buffer(make([]byte, 65536), 4<<20)
	completed := false
	for scanner.Scan() {
		var event struct {
			Type     string          `json:"type"`
			ThreadID string          `json:"thread_id"`
			Success  bool            `json:"success"`
			Message  string          `json:"message"`
			Error    json.RawMessage `json:"error"`
			Item     struct {
				ID      string          `json:"id"`
				Type    string          `json:"type"`
				Text    string          `json:"text"`
				Command string          `json:"command"`
				Output  string          `json:"aggregated_output"`
				Status  string          `json:"status"`
				Changes json.RawMessage `json:"changes"`
			} `json:"item"`
		}
		if json.Unmarshal(scanner.Bytes(), &event) != nil {
			continue
		}
		changed := false
		if event.Type == "thread.started" {
			session.ThreadID = event.ThreadID
			changed = true
		}
		if event.Type == "turn.completed" {
			// A retry can emit a transient error before the turn succeeds.
			outcome = "completed"
			message = ""
			changed = true
		}
		if event.Type == "error" || event.Type == "turn.failed" {
			outcome = "failed"
			message = event.Message
			if message == "" {
				var value struct {
					Message string `json:"message"`
				}
				_ = json.Unmarshal(event.Error, &value)
				message = value.Message
			}
			if message == "" {
				message = "供应商或 Codex 返回执行错误"
			}
			changed = true
		}
		if event.Type == "runner.completed" {
			completed = true
			if !event.Success {
				outcome = "failed"
				if message == "" {
					message = event.Message
				}
			}
		}
		if strings.HasPrefix(event.Type, "item.") {
			item := event.Item
			last := &session.Messages[len(session.Messages)-1]
			if item.Type == "agent_message" && event.Type == "item.completed" {
				if last.Text != "" {
					last.Text += "\n\n"
				}
				last.Text += clipText(item.Text, 32768)
				changed = true
			} else if item.Type == "command_execution" || item.Type == "file_change" || item.Type == "mcp_tool_call" || item.Type == "web_search" {
				text := item.Command
				if item.Output != "" {
					text += "\n" + item.Output
				}
				if len(item.Changes) > 0 {
					text = string(item.Changes)
				}
				if text == "" {
					text = item.Text
				}
				next := workEvent{ID: item.ID, Type: item.Type, Text: clipText(text, 16000), Status: item.Status}
				found := false
				for i := range last.Events {
					if last.Events[i].ID == next.ID {
						last.Events[i] = next
						found = true
						break
					}
				}
				if !found && len(last.Events) < 100 {
					last.Events = append(last.Events, next)
				}
				changed = true
			}
		}
		if changed {
			session.UpdatedAt = time.Now().Unix()
			boundTranscript(&session)
			session.Error = clipText(message, 4000)
			if err = s.saveWorkspace(ctx, "session", session.ID, session); err != nil {
				outcome = "failed"
				message = "保存任务记录失败"
				return
			}
		}
	}
	if scanner.Err() != nil && !errors.Is(scanner.Err(), context.Canceled) {
		outcome = "failed"
		message = "执行器连接中断，请检查进程并重试"
	}
	if !completed && outcome == "completed" {
		outcome = "interrupted"
		message = "执行器未返回完成状态，请检查任务结果"
	}
}

// Keep polling responses and encrypted writes bounded even when commands emit
// large logs. Older excerpts remain visible with an explicit truncation marker.
func boundTranscript(session *workSession) {
	// Limit the number of rendered command rows as well as their byte size.
	events := 0
	for _, m := range session.Messages {
		events += len(m.Events)
	}
	for i := range session.Messages {
		if events <= 200 {
			break
		}
		m := &session.Messages[i]
		drop := min(events-200, len(m.Events))
		if drop > 0 {
			m.Events = append([]workEvent(nil), m.Events[drop:]...)
			m.Text += "\n…较早的执行记录已省略"
			events -= drop
		}
	}
	size := 0
	for _, m := range session.Messages {
		size += len(m.Text)
		for _, e := range m.Events {
			size += len(e.Text)
		}
	}
	const budget = 512 * 1024
	shrink := func(value *string, retain int) {
		if size <= budget {
			return
		}
		old := len(*value)
		limit := max(retain, old-(size-budget))
		if old <= limit {
			return
		}
		const marker = "\n…输出已截断"
		end := limit - len(marker)
		for end > 0 && !utf8.RuneStart((*value)[end]) {
			end--
		}
		*value = (*value)[:end] + marker
		size += len(*value) - old
	}
	for i := range session.Messages {
		if size <= budget {
			break
		}
		m := &session.Messages[i]
		for j := range m.Events {
			shrink(&m.Events[j].Text, 64)
		}
		shrink(&m.Text, 256)
	}
}

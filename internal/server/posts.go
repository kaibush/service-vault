package server

import (
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"

	"service-vault/internal/store"
)

type postInput struct {
	Title   string `json:"title"`
	Content string `json:"content"`
	Tags    string `json:"tags"`
}

func (s *Server) listPosts(c *gin.Context) {
	posts, err := s.store.ListPosts(c.Request.Context(), c.Query("q"))
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取笔记列表")
		return
	}
	c.JSON(http.StatusOK, gin.H{"posts": posts})
}

func (s *Server) getPost(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	post, err := s.store.GetPost(c.Request.Context(), id)
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "笔记不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "无法读取笔记")
		return
	}
	c.JSON(http.StatusOK, post)
}

func (s *Server) createPost(c *gin.Context) {
	var input postInput
	if err := readJSON(c, &input); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	if message := validatePostInput(&input); message != "" {
		writeError(c, http.StatusBadRequest, message)
		return
	}
	post, err := s.store.CreatePost(c.Request.Context(), store.Post{
		Title: input.Title, Content: input.Content, Tags: input.Tags,
	})
	if err != nil {
		writeError(c, http.StatusInternalServerError, "创建笔记失败")
		return
	}
	c.JSON(http.StatusCreated, post)
}

func (s *Server) updatePost(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var input postInput
	if err := readJSON(c, &input); err != nil {
		writeError(c, http.StatusBadRequest, "请求格式不正确")
		return
	}
	if message := validatePostInput(&input); message != "" {
		writeError(c, http.StatusBadRequest, message)
		return
	}
	post, err := s.store.UpdatePost(c.Request.Context(), store.Post{
		ID: id, Title: input.Title, Content: input.Content, Tags: input.Tags,
	})
	if isNotFound(err) {
		writeError(c, http.StatusNotFound, "笔记不存在")
		return
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "保存笔记失败")
		return
	}
	c.JSON(http.StatusOK, post)
}

func (s *Server) deletePost(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	if err := s.store.DeletePost(c.Request.Context(), id); isNotFound(err) {
		writeError(c, http.StatusNotFound, "笔记不存在")
		return
	} else if err != nil {
		writeError(c, http.StatusInternalServerError, "删除笔记失败")
		return
	}
	c.Status(http.StatusNoContent)
}

func validatePostInput(input *postInput) string {
	input.Title = strings.TrimSpace(input.Title)
	input.Tags = strings.TrimSpace(input.Tags)
	if input.Title == "" {
		return "标题不能为空"
	}
	if utf8.RuneCountInString(input.Title) > 200 {
		return "标题最多 200 个字符"
	}
	if utf8.RuneCountInString(input.Tags) > 500 {
		return "标签最多 500 个字符"
	}
	if len(input.Content) > 1024*1024 {
		return "正文最多 1 MiB"
	}
	return ""
}

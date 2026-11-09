package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	_ "github.com/mattn/go-sqlite3"
)

var ErrNotFound = errors.New("record not found")

type Service struct {
	ID              int64  `json:"id"`
	CryptoID        string `json:"-"`
	Title           string `json:"title"`
	URL             string `json:"url"`
	Category        string `json:"category"`
	Tags            string `json:"tags"`
	UsernameEnc     []byte `json:"-"`
	PasswordEnc     []byte `json:"-"`
	NotesEnc        []byte `json:"-"`
	Favorite        bool   `json:"favorite"`
	ScreenshotCount int    `json:"screenshotCount"`
	CreatedAt       int64  `json:"createdAt"`
	UpdatedAt       int64  `json:"updatedAt"`
}

type Screenshot struct {
	ID           int64  `json:"id"`
	ServiceID    int64  `json:"serviceId"`
	StoredName   string `json:"-"`
	OriginalName string `json:"originalName"`
	MimeType     string `json:"mimeType"`
	Size         int64  `json:"size"`
	CreatedAt    int64  `json:"createdAt"`
}

type Session struct {
	TokenHash   []byte
	CSRFToken   string
	AuthVersion int64
	ExpiresAt   int64
}

type Post struct {
	ID        int64  `json:"id"`
	Title     string `json:"title"`
	Content   string `json:"content"`
	Excerpt   string `json:"excerpt"`
	Tags      string `json:"tags"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt int64  `json:"updatedAt"`
}

type Store struct {
	db *sql.DB
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite3", path)
	if err != nil {
		return nil, fmt.Errorf("open SQLite database: %w", err)
	}
	// A single connection is enough for a personal vault and keeps SQLite's
	// page cache and total process memory predictable.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)

	store := &Store{db: db}
	if err := store.initialize(); err != nil {
		db.Close()
		return nil, err
	}
	if err := os.Chmod(path, 0o600); err != nil {
		db.Close()
		return nil, fmt.Errorf("protect SQLite database: %w", err)
	}
	return store, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) Ping(ctx context.Context) error {
	return s.db.PingContext(ctx)
}

func (s *Store) GetSetting(ctx context.Context, key string) ([]byte, error) {
	var value []byte
	err := s.db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key=?`, key).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return value, err
}

func (s *Store) SetSetting(ctx context.Context, key string, value []byte) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`, key, value, time.Now().Unix())
	return err
}

func (s *Store) initialize() error {
	statements := []string{
		`PRAGMA journal_mode = WAL`,
		`PRAGMA synchronous = NORMAL`,
		`PRAGMA foreign_keys = ON`,
		`PRAGMA busy_timeout = 10000`,
		`PRAGMA cache_size = -4096`,
		`PRAGMA temp_store = MEMORY`,
		`CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY,
			value BLOB NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS services (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			crypto_id TEXT NOT NULL UNIQUE,
			title TEXT NOT NULL,
			url TEXT NOT NULL DEFAULT '',
			category TEXT NOT NULL DEFAULT '',
			tags TEXT NOT NULL DEFAULT '',
			username_enc BLOB NOT NULL,
			password_enc BLOB NOT NULL,
			notes_enc BLOB NOT NULL,
			favorite INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS screenshots (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
			stored_name TEXT NOT NULL UNIQUE,
			original_name TEXT NOT NULL,
			mime_type TEXT NOT NULL,
			size INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS sessions (
			token_hash BLOB PRIMARY KEY,
			csrf_token TEXT NOT NULL,
			auth_version INTEGER NOT NULL,
			expires_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS posts (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			title TEXT NOT NULL,
			content TEXT NOT NULL DEFAULT '',
			tags TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_services_title ON services(title COLLATE NOCASE)`,
		`CREATE INDEX IF NOT EXISTS idx_services_category ON services(category COLLATE NOCASE)`,
		`CREATE INDEX IF NOT EXISTS idx_screenshots_service ON screenshots(service_id)`,
		`CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)`,
		`CREATE INDEX IF NOT EXISTS idx_posts_updated ON posts(updated_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_posts_title ON posts(title COLLATE NOCASE)`,
	}
	for _, statement := range statements {
		if _, err := s.db.Exec(statement); err != nil {
			return fmt.Errorf("initialize SQLite: %w", err)
		}
	}
	return nil
}

func (s *Store) SetupComplete(ctx context.Context) (bool, error) {
	var count int
	err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM settings WHERE key='admin_password_hash'`).Scan(&count)
	return count > 0, err
}

func (s *Store) AdminPasswordHash(ctx context.Context) ([]byte, error) {
	var value []byte
	err := s.db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='admin_password_hash'`).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return value, err
}

func (s *Store) AuthVersion(ctx context.Context) (int64, error) {
	var value string
	err := s.db.QueryRowContext(ctx, `SELECT CAST(value AS TEXT) FROM settings WHERE key='auth_version'`).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	var version int64
	if _, err := fmt.Sscan(value, &version); err != nil {
		return 0, fmt.Errorf("invalid auth version: %w", err)
	}
	return version, nil
}

func (s *Store) SetAdminPassword(ctx context.Context, hash []byte) (int64, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var current int64
	var text string
	err = tx.QueryRowContext(ctx, `SELECT CAST(value AS TEXT) FROM settings WHERE key='auth_version'`).Scan(&text)
	if err == nil {
		if _, scanErr := fmt.Sscan(text, &current); scanErr != nil {
			return 0, scanErr
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	version := current + 1
	now := time.Now().Unix()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO settings(key,value,updated_at) VALUES('admin_password_hash',?,?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
	`, hash, now); err != nil {
		return 0, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO settings(key,value,updated_at) VALUES('auth_version',?,?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
	`, fmt.Sprintf("%d", version), now); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return version, nil
}

func (s *Store) CreateSession(ctx context.Context, session Session) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO sessions(token_hash,csrf_token,auth_version,expires_at) VALUES(?,?,?,?)
	`, session.TokenHash, session.CSRFToken, session.AuthVersion, session.ExpiresAt)
	return err
}

func (s *Store) GetSession(ctx context.Context, tokenHash []byte) (Session, error) {
	var session Session
	err := s.db.QueryRowContext(ctx, `
		SELECT token_hash,csrf_token,auth_version,expires_at FROM sessions WHERE token_hash=?
	`, tokenHash).Scan(&session.TokenHash, &session.CSRFToken, &session.AuthVersion, &session.ExpiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return Session{}, ErrNotFound
	}
	return session, err
}

func (s *Store) DeleteSession(ctx context.Context, tokenHash []byte) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash=?`, tokenHash)
	return err
}

func (s *Store) DeleteAllSessions(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions`)
	return err
}

func (s *Store) PruneSessions(ctx context.Context, now int64) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= ?`, now)
	return err
}

func scanService(scanner interface{ Scan(...any) error }) (Service, error) {
	var service Service
	var favorite int
	err := scanner.Scan(
		&service.ID, &service.CryptoID, &service.Title, &service.URL,
		&service.Category, &service.Tags, &service.UsernameEnc,
		&service.PasswordEnc, &service.NotesEnc, &favorite,
		&service.CreatedAt, &service.UpdatedAt, &service.ScreenshotCount,
	)
	service.Favorite = favorite != 0
	return service, err
}

const serviceColumns = `
	s.id,s.crypto_id,s.title,s.url,s.category,s.tags,
	s.username_enc,s.password_enc,s.notes_enc,s.favorite,
	s.created_at,s.updated_at,
	(SELECT count(*) FROM screenshots x WHERE x.service_id=s.id)
`

func (s *Store) CreateService(ctx context.Context, service Service) (Service, error) {
	now := time.Now().Unix()
	result, err := s.db.ExecContext(ctx, `
		INSERT INTO services(
			crypto_id,title,url,category,tags,username_enc,password_enc,notes_enc,
			favorite,created_at,updated_at
		) VALUES(?,?,?,?,?,?,?,?,?,?,?)
	`, service.CryptoID, service.Title, service.URL, service.Category, service.Tags,
		service.UsernameEnc, service.PasswordEnc, service.NotesEnc, boolInt(service.Favorite), now, now)
	if err != nil {
		return Service{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return Service{}, err
	}
	return s.GetService(ctx, id)
}

func (s *Store) GetService(ctx context.Context, id int64) (Service, error) {
	service, err := scanService(s.db.QueryRowContext(ctx,
		`SELECT `+serviceColumns+` FROM services s WHERE s.id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Service{}, ErrNotFound
	}
	return service, err
}

func (s *Store) ListServices(ctx context.Context, query, category string) ([]Service, error) {
	conditions := []string{"1=1"}
	arguments := []any{}
	if query = strings.TrimSpace(query); query != "" {
		pattern := "%" + escapeLike(query) + "%"
		conditions = append(conditions, `(s.title LIKE ? ESCAPE '\' OR s.url LIKE ? ESCAPE '\' OR s.category LIKE ? ESCAPE '\' OR s.tags LIKE ? ESCAPE '\')`)
		arguments = append(arguments, pattern, pattern, pattern, pattern)
	}
	if category = strings.TrimSpace(category); category != "" {
		conditions = append(conditions, `s.category = ? COLLATE NOCASE`)
		arguments = append(arguments, category)
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+serviceColumns+` FROM services s WHERE `+strings.Join(conditions, " AND ")+` ORDER BY s.favorite DESC,s.created_at DESC,s.id DESC`,
		arguments...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	services := make([]Service, 0)
	for rows.Next() {
		service, err := scanService(rows)
		if err != nil {
			return nil, err
		}
		services = append(services, service)
	}
	return services, rows.Err()
}

func (s *Store) Categories(ctx context.Context) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT DISTINCT category FROM services WHERE trim(category)<>'' ORDER BY category COLLATE NOCASE`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	categories := make([]string, 0)
	for rows.Next() {
		var category string
		if err := rows.Scan(&category); err != nil {
			return nil, err
		}
		categories = append(categories, category)
	}
	return categories, rows.Err()
}

func (s *Store) UpdateService(ctx context.Context, service Service) (Service, error) {
	result, err := s.db.ExecContext(ctx, `
		UPDATE services SET title=?,url=?,category=?,tags=?,username_enc=?,password_enc=?,
		notes_enc=?,favorite=?,updated_at=? WHERE id=?
	`, service.Title, service.URL, service.Category, service.Tags, service.UsernameEnc,
		service.PasswordEnc, service.NotesEnc, boolInt(service.Favorite), time.Now().Unix(), service.ID)
	if err != nil {
		return Service{}, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return Service{}, err
	}
	if count != 1 {
		return Service{}, ErrNotFound
	}
	return s.GetService(ctx, service.ID)
}

func (s *Store) SetFavorite(ctx context.Context, id int64, favorite bool) (Service, error) {
	result, err := s.db.ExecContext(ctx, `UPDATE services SET favorite=?,updated_at=? WHERE id=?`, boolInt(favorite), time.Now().Unix(), id)
	if err != nil {
		return Service{}, err
	}
	count, _ := result.RowsAffected()
	if count != 1 {
		return Service{}, ErrNotFound
	}
	return s.GetService(ctx, id)
}

func (s *Store) DeleteService(ctx context.Context, id int64) ([]string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `SELECT stored_name FROM screenshots WHERE service_id=?`, id)
	if err != nil {
		return nil, err
	}
	var names []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return nil, err
		}
		names = append(names, name)
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	result, err := tx.ExecContext(ctx, `DELETE FROM services WHERE id=?`, id)
	if err != nil {
		return nil, err
	}
	count, _ := result.RowsAffected()
	if count != 1 {
		return nil, ErrNotFound
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return names, nil
}

func (s *Store) AddScreenshot(ctx context.Context, screenshot Screenshot) (Screenshot, error) {
	now := time.Now().Unix()
	result, err := s.db.ExecContext(ctx, `
		INSERT INTO screenshots(service_id,stored_name,original_name,mime_type,size,created_at)
		VALUES(?,?,?,?,?,?)
	`, screenshot.ServiceID, screenshot.StoredName, screenshot.OriginalName, screenshot.MimeType, screenshot.Size, now)
	if err != nil {
		return Screenshot{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return Screenshot{}, err
	}
	return s.GetScreenshot(ctx, id)
}

func (s *Store) GetScreenshot(ctx context.Context, id int64) (Screenshot, error) {
	var screenshot Screenshot
	err := s.db.QueryRowContext(ctx, `
		SELECT id,service_id,stored_name,original_name,mime_type,size,created_at
		FROM screenshots WHERE id=?
	`, id).Scan(&screenshot.ID, &screenshot.ServiceID, &screenshot.StoredName,
		&screenshot.OriginalName, &screenshot.MimeType, &screenshot.Size, &screenshot.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return Screenshot{}, ErrNotFound
	}
	return screenshot, err
}

func (s *Store) ScreenshotsForService(ctx context.Context, serviceID int64) ([]Screenshot, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id,service_id,stored_name,original_name,mime_type,size,created_at
		FROM screenshots WHERE service_id=? ORDER BY created_at DESC,id DESC
	`, serviceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var screenshots []Screenshot
	for rows.Next() {
		var screenshot Screenshot
		if err := rows.Scan(&screenshot.ID, &screenshot.ServiceID, &screenshot.StoredName,
			&screenshot.OriginalName, &screenshot.MimeType, &screenshot.Size, &screenshot.CreatedAt); err != nil {
			return nil, err
		}
		screenshots = append(screenshots, screenshot)
	}
	return screenshots, rows.Err()
}

func (s *Store) ScreenshotCount(ctx context.Context, serviceID int64) (int, error) {
	var count int
	err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM screenshots WHERE service_id=?`, serviceID).Scan(&count)
	return count, err
}

func (s *Store) DeleteScreenshot(ctx context.Context, id int64) (Screenshot, error) {
	screenshot, err := s.GetScreenshot(ctx, id)
	if err != nil {
		return Screenshot{}, err
	}
	if _, err := s.db.ExecContext(ctx, `DELETE FROM screenshots WHERE id=?`, id); err != nil {
		return Screenshot{}, err
	}
	return screenshot, nil
}

func (s *Store) ServiceCount(ctx context.Context) (int, error) {
	var count int
	err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM services`).Scan(&count)
	return count, err
}

func (s *Store) ListPosts(ctx context.Context, query string) ([]Post, error) {
	conditions := []string{"1=1"}
	arguments := []any{}
	if query = strings.TrimSpace(query); query != "" {
		pattern := "%" + escapeLike(query) + "%"
		conditions = append(conditions, `(title LIKE ? ESCAPE '\' OR tags LIKE ? ESCAPE '\' OR content LIKE ? ESCAPE '\')`)
		arguments = append(arguments, pattern, pattern, pattern)
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id,title,substr(content,1,400),tags,created_at,updated_at FROM posts WHERE `+strings.Join(conditions, " AND ")+` ORDER BY updated_at DESC,id DESC`,
		arguments...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	posts := make([]Post, 0)
	for rows.Next() {
		var post Post
		var content string
		if err := rows.Scan(&post.ID, &post.Title, &content, &post.Tags, &post.CreatedAt, &post.UpdatedAt); err != nil {
			return nil, err
		}
		post.Excerpt = makeExcerpt(content)
		posts = append(posts, post)
	}
	return posts, rows.Err()
}

func (s *Store) GetPost(ctx context.Context, id int64) (Post, error) {
	var post Post
	err := s.db.QueryRowContext(ctx,
		`SELECT id,title,content,tags,created_at,updated_at FROM posts WHERE id=?`, id,
	).Scan(&post.ID, &post.Title, &post.Content, &post.Tags, &post.CreatedAt, &post.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return Post{}, ErrNotFound
	}
	if err != nil {
		return Post{}, err
	}
	return post, nil
}

func (s *Store) CreatePost(ctx context.Context, post Post) (Post, error) {
	now := time.Now().Unix()
	result, err := s.db.ExecContext(ctx,
		`INSERT INTO posts(title,content,tags,created_at,updated_at) VALUES(?,?,?,?,?)`,
		post.Title, post.Content, post.Tags, now, now)
	if err != nil {
		return Post{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return Post{}, err
	}
	return s.GetPost(ctx, id)
}

func (s *Store) UpdatePost(ctx context.Context, post Post) (Post, error) {
	result, err := s.db.ExecContext(ctx,
		`UPDATE posts SET title=?,content=?,tags=?,updated_at=? WHERE id=?`,
		post.Title, post.Content, post.Tags, time.Now().Unix(), post.ID)
	if err != nil {
		return Post{}, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return Post{}, err
	}
	if count != 1 {
		return Post{}, ErrNotFound
	}
	return s.GetPost(ctx, post.ID)
}

func (s *Store) DeletePost(ctx context.Context, id int64) error {
	result, err := s.db.ExecContext(ctx, `DELETE FROM posts WHERE id=?`, id)
	if err != nil {
		return err
	}
	count, _ := result.RowsAffected()
	if count != 1 {
		return ErrNotFound
	}
	return nil
}

func makeExcerpt(content string) string {
	// Collapse whitespace so the list preview stays on a tidy single line.
	fields := strings.Fields(content)
	text := strings.Join(fields, " ")
	const limit = 140
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	runes := []rune(text)
	return strings.TrimRight(string(runes[:limit]), " ") + "…"
}

func escapeLike(value string) string {
	value = strings.ReplaceAll(value, `\`, `\\`)
	value = strings.ReplaceAll(value, `%`, `\%`)
	return strings.ReplaceAll(value, `_`, `\_`)
}

func boolInt(value bool) int {
	if value {
		return 1
	}
	return 0
}

func SortedTags(value string) []string {
	parts := strings.FieldsFunc(value, func(r rune) bool { return r == ',' || r == '，' })
	seen := make(map[string]struct{}, len(parts))
	tags := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		key := strings.ToLower(part)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		tags = append(tags, part)
	}
	sort.Strings(tags)
	return tags
}

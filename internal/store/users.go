package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/mattn/go-sqlite3"
)

type User struct {
	ID           int64  `json:"id"`
	Username     string `json:"username"`
	DisplayName  string `json:"displayName"`
	Role         string `json:"role"`
	Disabled     bool   `json:"disabled"`
	CreatedAt    int64  `json:"createdAt"`
	UpdatedAt    int64  `json:"updatedAt"`
	LastLoginAt  int64  `json:"lastLoginAt"`
	PasswordHash []byte `json:"-"`
	AuthVersion  int64  `json:"-"`
}

var (
	ErrUserExists    = errors.New("用户名已被使用")
	ErrLastAdmin     = errors.New("必须保留至少一位启用的管理员")
	ErrSetupComplete = errors.New("系统已经初始化")
	ErrUserChanged   = errors.New("用户状态已更新，请刷新后重试")
)

// Migrate the password-only installation without ever knowing its password.
// Old sessions are intentionally invalidated so the next login uses a username.
func (s *Store) initUsers() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`CREATE TABLE IF NOT EXISTS users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		username TEXT NOT NULL UNIQUE COLLATE NOCASE,
		display_name TEXT NOT NULL DEFAULT '',
		password_hash BLOB NOT NULL,
		role TEXT NOT NULL CHECK(role IN ('admin','member')),
		disabled INTEGER NOT NULL DEFAULT 0,
		auth_version INTEGER NOT NULL DEFAULT 1,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		last_login_at INTEGER NOT NULL DEFAULT 0
	)`); err != nil {
		return err
	}
	var columns int
	if err = tx.QueryRow(`SELECT count(*) FROM pragma_table_info('sessions') WHERE name='user_id'`).Scan(&columns); err != nil {
		return err
	}
	if columns == 0 {
		if _, err = tx.Exec(`ALTER TABLE sessions ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE`); err != nil {
			return err
		}
	}
	var hash []byte
	err = tx.QueryRow(`SELECT value FROM settings WHERE key='admin_password_hash'`).Scan(&hash)
	if err == nil {
		now := time.Now().Unix()
		if _, err = tx.Exec(`INSERT INTO users(username,display_name,password_hash,role,created_at,updated_at)
			SELECT 'admin','管理员',?,'admin',?,? WHERE NOT EXISTS(SELECT 1 FROM users)`, hash, now, now); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM settings WHERE key IN ('admin_password_hash','auth_version')`); err != nil {
			return err
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if _, err = tx.Exec(`DELETE FROM sessions WHERE user_id IS NULL`); err != nil {
		return err
	}
	if _, err = tx.Exec(`CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`); err != nil {
		return err
	}
	return tx.Commit()
}

const userColumns = `id,username,display_name,password_hash,role,disabled,auth_version,created_at,updated_at,last_login_at`

func scanUser(row interface{ Scan(...any) error }) (User, error) {
	var u User
	err := row.Scan(&u.ID, &u.Username, &u.DisplayName, &u.PasswordHash, &u.Role, &u.Disabled, &u.AuthVersion, &u.CreatedAt, &u.UpdatedAt, &u.LastLoginAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return u, err
}
func (s *Store) User(ctx context.Context, id int64) (User, error) {
	return scanUser(s.db.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE id=?`, id))
}
func (s *Store) UserByUsername(ctx context.Context, username string) (User, error) {
	return scanUser(s.db.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE username=? COLLATE NOCASE`, strings.TrimSpace(username)))
}
func (s *Store) Users(ctx context.Context) ([]User, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+userColumns+` FROM users ORDER BY created_at,id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	users := []User{}
	for rows.Next() {
		u, e := scanUser(rows)
		if e != nil {
			return nil, e
		}
		users = append(users, u)
	}
	return users, rows.Err()
}
func userWriteError(err error) error {
	var sqliteErr sqlite3.Error
	if errors.As(err, &sqliteErr) && sqliteErr.ExtendedCode == sqlite3.ErrConstraintUnique {
		return ErrUserExists
	}
	return err
}
func (s *Store) CreateUser(ctx context.Context, u User, initial bool) (User, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return u, err
	}
	defer tx.Rollback()
	if initial {
		var count int
		if err = tx.QueryRowContext(ctx, `SELECT count(*) FROM users`).Scan(&count); err != nil {
			return u, err
		}
		if count != 0 {
			return u, ErrSetupComplete
		}
	}
	u.Username = strings.ToLower(strings.TrimSpace(u.Username))
	u.AuthVersion = 1
	u.CreatedAt = time.Now().Unix()
	u.UpdatedAt = u.CreatedAt
	result, err := tx.ExecContext(ctx, `INSERT INTO users(username,display_name,password_hash,role,disabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`, u.Username, u.DisplayName, u.PasswordHash, u.Role, u.Disabled, u.CreatedAt, u.UpdatedAt)
	if err != nil {
		return u, userWriteError(err)
	}
	u.ID, err = result.LastInsertId()
	if err != nil {
		return u, err
	}
	return u, tx.Commit()
}
func ensureOtherAdmin(ctx context.Context, tx *sql.Tx, current User) error {
	if current.Role != "admin" || current.Disabled {
		return nil
	}
	var count int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM users WHERE role='admin' AND disabled=0 AND id<>?`, current.ID).Scan(&count); err != nil {
		return err
	}
	if count == 0 {
		return ErrLastAdmin
	}
	return nil
}
func (s *Store) UpdateUser(ctx context.Context, u User) (User, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return u, err
	}
	defer tx.Rollback()
	current, err := scanUser(tx.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE id=?`, u.ID))
	if err != nil {
		return u, err
	}
	if current.AuthVersion != u.AuthVersion {
		return u, ErrUserChanged
	}
	if u.Role != "admin" || u.Disabled {
		if err = ensureOtherAdmin(ctx, tx, current); err != nil {
			return u, err
		}
	}
	if len(u.PasswordHash) == 0 {
		u.PasswordHash = current.PasswordHash
	}
	u.Username = strings.ToLower(strings.TrimSpace(u.Username))
	u.AuthVersion++
	u.UpdatedAt = time.Now().Unix()
	_, err = tx.ExecContext(ctx, `UPDATE users SET username=?,display_name=?,password_hash=?,role=?,disabled=?,auth_version=?,updated_at=? WHERE id=?`, u.Username, u.DisplayName, u.PasswordHash, u.Role, u.Disabled, u.AuthVersion, u.UpdatedAt, u.ID)
	if err != nil {
		return u, userWriteError(err)
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, u.ID); err != nil {
		return u, err
	}
	return u, tx.Commit()
}
func (s *Store) DeleteUser(ctx context.Context, id int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	u, err := scanUser(tx.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE id=?`, id))
	if err != nil {
		return err
	}
	if err = ensureOtherAdmin(ctx, tx, u); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM users WHERE id=?`, id); err != nil {
		return err
	}
	return tx.Commit()
}
func (s *Store) RecordLogin(ctx context.Context, id int64) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET last_login_at=? WHERE id=?`, time.Now().Unix(), id)
	return err
}

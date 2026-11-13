package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// Workspace records contain authenticated, encrypted JSON. Kind and ID only
// identify the record; credentials, project paths and transcripts stay encrypted.
type WorkspaceRecord struct {
	Kind, ID             string
	Data                 []byte
	CreatedAt, UpdatedAt int64
}

func (s *Store) InitWorkspace() error {
	_, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS workspace_records(kind TEXT NOT NULL,id TEXT NOT NULL,data BLOB NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(kind,id))`)
	return err
}
func (s *Store) WorkspaceRecords(ctx context.Context, kind string) ([]WorkspaceRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT kind,id,data,created_at,updated_at FROM workspace_records WHERE kind=? ORDER BY created_at DESC,id`, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []WorkspaceRecord{}
	for rows.Next() {
		var r WorkspaceRecord
		if err = rows.Scan(&r.Kind, &r.ID, &r.Data, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		result = append(result, r)
	}
	return result, rows.Err()
}
func (s *Store) WorkspaceRecord(ctx context.Context, kind, id string) (WorkspaceRecord, error) {
	var r WorkspaceRecord
	err := s.db.QueryRowContext(ctx, `SELECT kind,id,data,created_at,updated_at FROM workspace_records WHERE kind=? AND id=?`, kind, id).Scan(&r.Kind, &r.ID, &r.Data, &r.CreatedAt, &r.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return r, err
}
func (s *Store) SaveWorkspaceRecords(ctx context.Context, records []WorkspaceRecord) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, r := range records {
		if r.CreatedAt == 0 {
			r.CreatedAt = time.Now().Unix()
		}
		if r.UpdatedAt == 0 {
			r.UpdatedAt = time.Now().Unix()
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO workspace_records(kind,id,data,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at`, r.Kind, r.ID, r.Data, r.CreatedAt, r.UpdatedAt)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}
func (s *Store) DeleteWorkspaceRecord(ctx context.Context, kind, id string) error {
	result, err := s.db.ExecContext(ctx, `DELETE FROM workspace_records WHERE kind=? AND id=?`, kind, id)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return ErrNotFound
	}
	return err
}

// DeleteWorkspaceRecords removes a table and its rows as a single transaction.
func (s *Store) DeleteWorkspaceRecords(ctx context.Context, records []WorkspaceRecord) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, r := range records {
		if _, err = tx.ExecContext(ctx, `DELETE FROM workspace_records WHERE kind=? AND id=?`, r.Kind, r.ID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) DeleteWorkspaceSession(ctx context.Context, id string) error {
	result, err := s.db.ExecContext(ctx, `DELETE FROM workspace_records WHERE kind IN ('session','session-summary') AND id=?`, id)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return ErrNotFound
	}
	return err
}

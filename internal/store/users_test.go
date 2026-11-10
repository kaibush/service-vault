package store

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"sync"
	"testing"

	"service-vault/internal/vaultcrypto"
)

func TestLegacyUserMigrationPreservesPasswordAndInvalidatesSessions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "vault.db")
	db, err := sql.Open("sqlite3", path)
	if err != nil {
		t.Fatal(err)
	}
	hash, err := vaultcrypto.HashPassword("legacy-password-preserved")
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{`CREATE TABLE settings(key TEXT PRIMARY KEY,value BLOB NOT NULL,updated_at INTEGER NOT NULL)`, `CREATE TABLE sessions(token_hash BLOB PRIMARY KEY,csrf_token TEXT NOT NULL,auth_version INTEGER NOT NULL,expires_at INTEGER NOT NULL)`} {
		if _, err = db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.Exec(`INSERT INTO settings VALUES('admin_password_hash',?,1),('auth_version','4',1),('storage','unchanged',1)`, hash); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO sessions VALUES(?,'old-csrf',4,9999999999)`, []byte("legacy-token")); err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	u, err := s.UserByUsername(ctx, "ADMIN")
	if err != nil || u.Role != "admin" || u.Disabled || !bytes.Equal(hash, u.PasswordHash) || !vaultcrypto.CheckPassword(u.PasswordHash, "legacy-password-preserved") {
		t.Fatal("legacy administrator was not preserved")
	}
	if _, err = s.GetSession(ctx, []byte("legacy-token")); !errors.Is(err, ErrNotFound) {
		t.Fatal("legacy session survived")
	}
	if _, err = s.GetSetting(ctx, "admin_password_hash"); !errors.Is(err, ErrNotFound) {
		t.Fatal("legacy login hash still active")
	}
	if v, err := s.GetSetting(ctx, "storage"); err != nil || string(v) != "unchanged" {
		t.Fatal("unrelated setting changed")
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	users, err := s.Users(ctx)
	if err != nil || len(users) != 1 || users[0].ID != u.ID {
		t.Fatal("migration is not idempotent")
	}
}

func TestConcurrentAdminDemotionRetainsAnAdministrator(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := context.Background()
	a, err := s.CreateUser(ctx, User{Username: "first", Role: "admin", PasswordHash: []byte("hash")}, true)
	if err != nil {
		t.Fatal(err)
	}
	b, err := s.CreateUser(ctx, User{Username: "second", Role: "admin", PasswordHash: []byte("hash")}, false)
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for _, u := range []User{a, b} {
		wg.Add(1)
		go func(u User) { defer wg.Done(); u.Role = "member"; _, e := s.UpdateUser(ctx, u); results <- e }(u)
	}
	wg.Wait()
	close(results)
	success, protected := 0, 0
	for e := range results {
		if e == nil {
			success++
		} else if errors.Is(e, ErrLastAdmin) {
			protected++
		} else {
			t.Fatal(e)
		}
	}
	if success != 1 || protected != 1 {
		t.Fatal("last administrator protection failed")
	}
}

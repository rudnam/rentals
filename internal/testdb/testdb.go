// Package testdb gives tests a migrated, empty SQLite database of their own.
package testdb

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"

	"github.com/rudnam/rentals/internal/db"
)

// Open creates a fresh database file in the test's temporary folder and
// applies the migrations. Each test gets its own, so tests can run in
// parallel and need no setup: plain `go test ./...` runs them all.
func Open(t testing.TB) *sql.DB {
	t.Helper()
	ctx := context.Background()
	conn, err := db.Open(ctx, filepath.Join(t.TempDir(), "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	if err := db.Migrate(ctx, conn); err != nil {
		t.Fatal(err)
	}
	return conn
}

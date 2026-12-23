// Package db opens the app's SQLite database, applies schema migrations, and
// holds the errors every store shares.
//
// SQLite runs inside the app process (pure Go, no cgo), in WAL mode, so reads
// never wait for writes. The file lives on the app's /data volume; Litestream
// on the host streams every change to S3 (rudnam/rudnam-infra).
package db

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

// ErrNotFound is returned by stores when a row does not exist (or belongs to
// someone else, which callers must not be able to tell apart).
var ErrNotFound = errors.New("not found")

// IsUniqueViolation reports whether err is a UNIQUE or PRIMARY KEY constraint error.
func IsUniqueViolation(err error) bool {
	var e *sqlite.Error
	if !errors.As(err, &e) {
		return false
	}
	code := e.Code()
	return code == sqlite3.SQLITE_CONSTRAINT_UNIQUE || code == sqlite3.SQLITE_CONSTRAINT_PRIMARYKEY
}

// Now is the current time in UTC. Timestamps are stored as UTC text, which
// sorts and compares correctly only if every one of them is UTC, so store
// times made from Now (or converted with .UTC()).
func Now() time.Time { return time.Now().UTC() }

//go:embed migrations/*.sql
var migrationFiles embed.FS

// Open opens (creating if needed) the database file at path.
//
// Every transaction starts with BEGIN IMMEDIATE, so a transaction that will
// write takes the write lock up front instead of failing halfway; other
// writers wait for it (busy_timeout) rather than erroring. With the few writes
// a minute these apps make, one pool for reads and writes is enough.
func Open(ctx context.Context, path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, fmt.Errorf("create database folder: %w", err)
	}
	dsn := "file:" + path +
		"?_pragma=journal_mode(WAL)" +
		"&_pragma=synchronous(NORMAL)" +
		"&_pragma=busy_timeout(5000)" +
		"&_pragma=foreign_keys(1)" +
		"&_txlock=immediate" +
		// Times as '2006-01-02 15:04:05.999999999+00:00' (UTC from db.Now()),
		// the form SQLite's own date functions and rudnam-pg2sqlite write,
		// so stored times compare correctly as text.
		"&_time_format=sqlite" +
		// Every time is written as UTC, whatever its zone, so stored times
		// compare as text even when one came in with an offset.
		"&_timezone=UTC"
	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	conn.SetMaxOpenConns(4)
	conn.SetConnMaxIdleTime(5 * time.Minute)
	if err := conn.PingContext(ctx); err != nil {
		conn.Close()
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return conn, nil
}

// Migrate applies every embedded migration that has not run yet, in file-name
// order, each in its own transaction.
//
// Migrations only go forward. While old and new versions of the app run side
// by side (a deploy), the old one must still work on the new schema: add
// columns and tables first, and remove them in a later release.
func Migrate(ctx context.Context, conn *sql.DB) error {
	if _, err := conn.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version    INTEGER PRIMARY KEY,
		applied_at DATETIME NOT NULL)`); err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}

	names, err := fs.Glob(migrationFiles, "migrations/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(names)

	for _, name := range names {
		base := strings.TrimPrefix(name, "migrations/")
		version, err := strconv.Atoi(strings.SplitN(base, "_", 2)[0])
		if err != nil {
			return fmt.Errorf("migration %s: file name must start with a number", base)
		}
		body, err := migrationFiles.ReadFile(name)
		if err != nil {
			return err
		}
		if err := apply(ctx, conn, version, base, string(body)); err != nil {
			return err
		}
	}
	return nil
}

// apply runs one migration unless it has run already. The check and the
// migration share a write transaction, so two processes starting at once
// (old and new during a deploy) can't both run it.
func apply(ctx context.Context, conn *sql.DB, version int, name, body string) error {
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var applied bool
	if err := tx.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = ?)`, version).Scan(&applied); err != nil {
		return err
	}
	if applied {
		return nil
	}
	if _, err := tx.ExecContext(ctx, body); err != nil {
		return fmt.Errorf("migration %s: %w", name, err)
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, version, Now()); err != nil {
		return err
	}
	return tx.Commit()
}

package db

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
)

// An id is never given again after its row is deleted, as in PostgreSQL:
// without AUTOINCREMENT, SQLite gives a new row the highest id again once
// that row is gone, and anything that still names the old one (a phone's
// copy, a deleted record kept to restore) would name the new one.
func TestIDsAreNeverReused(t *testing.T) {
	conn, err := Open(context.Background(), filepath.Join(t.TempDir(), "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := Migrate(context.Background(), conn); err != nil {
		t.Fatal(err)
	}
	rows, err := conn.Query(`SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	checked := 0
	for rows.Next() {
		var name, sql string
		if err := rows.Scan(&name, &sql); err != nil {
			t.Fatal(err)
		}
		for _, line := range strings.Split(sql, "\n") {
			f := strings.Fields(strings.ToUpper(line))
			if len(f) >= 4 && f[0] == "ID" {
				checked++
			}
			if len(f) >= 4 && f[0] == "ID" && f[1] == "INTEGER" && f[2] == "PRIMARY" && strings.TrimRight(f[3], ",") == "KEY" &&
				(len(f) < 5 || strings.TrimRight(f[4], ",") != "AUTOINCREMENT") {
				t.Errorf("table %s: id INTEGER PRIMARY KEY without AUTOINCREMENT reuses deleted rows' ids", name)
			}
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if checked == 0 {
		t.Fatal("no table has an id column: did the migrations run?")
	}
}

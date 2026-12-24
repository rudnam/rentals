package db

import (
	"context"
	"path/filepath"
	"testing"
)

// The 19th becomes the 20th in the latest month only, and a day someone chose
// stays.
func TestCutOffMovesToThe20th(t *testing.T) {
	ctx := context.Background()
	conn, err := Open(ctx, filepath.Join(t.TempDir(), "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := Migrate(ctx, conn); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := conn.ExecContext(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	for user, email := range map[int]string{1: "a@example.com", 2: "b@example.com"} {
		exec(`INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, '', ?)`, user, email, Now())
	}
	for _, m := range [][4]any{
		{1, "2026-10-11", "2026-11-10", "2026-11-19"},
		{1, "2026-11-11", "2026-12-10", "2026-12-19"},
		{2, "2026-11-11", "2026-12-10", "2026-12-15"},
	} {
		exec(`INSERT INTO billing_periods (user_id, label, starts_on, ends_on, cut_off_date, created_at) VALUES (?, '', ?, ?, ?, ?)`, m[0], m[1], m[2], m[3], Now())
	}
	file, err := migrationFiles.ReadFile("migrations/006_cut_off_20th.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(file))
	rows, err := conn.Query(`SELECT cut_off_date FROM billing_periods ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for _, want := range []string{"2026-11-19", "2026-12-20", "2026-12-15"} {
		var got string
		if !rows.Next() || rows.Scan(&got) != nil || got != want {
			t.Errorf("cut-off: got %q, want %s", got, want)
		}
	}
}

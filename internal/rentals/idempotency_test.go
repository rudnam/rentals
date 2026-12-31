package rentals

import (
	"context"
	"errors"
	"testing"

	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/testdb"
)

func TestChangeIdempotent(t *testing.T) {
	conn := testdb.Open(t)
	newUser := func(email string) int64 {
		var id int64
		if err := conn.QueryRow(`INSERT INTO users (email, password_hash, created_at) VALUES (?, '', ?) RETURNING id`, email, db.Now()).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	u1 := newUser("owner1@example.com")
	u2 := newUser("owner2@example.com")
	st := NewStore(conn)
	ctx := context.Background()

	// First call with key "k1" applies the change.
	calls := 0
	b1, err := st.ChangeIdempotent(ctx, u1, "owner1@example.com", "k1", func(c *change) error {
		calls++
		return addProperty(c, 0, PropertyInput{Name: "Building A"})
	})
	if err != nil {
		t.Fatalf("first ChangeIdempotent: %v", err)
	}
	if calls != 1 || len(b1.Properties) != 1 {
		t.Fatalf("got calls=%d properties=%d, want 1 and 1", calls, len(b1.Properties))
	}

	// Replaying the same key for the same user skips fn and returns the book.
	b2, err := st.ChangeIdempotent(ctx, u1, "owner1@example.com", "k1", func(c *change) error {
		calls++
		return addProperty(c, 0, PropertyInput{Name: "Building B"})
	})
	if err != nil {
		t.Fatalf("replay ChangeIdempotent: %v", err)
	}
	if calls != 1 || len(b2.Properties) != 1 || b2.Properties[0].Name != "Building A" {
		t.Fatalf("replay mutated state: calls=%d properties=%+v", calls, b2.Properties)
	}

	// A failed change rolls back the key so retrying with the same key runs fn.
	boom := errors.New("temporary failure")
	if _, err := st.ChangeIdempotent(ctx, u1, "owner1@example.com", "k2", func(c *change) error {
		return boom
	}); !errors.Is(err, boom) {
		t.Fatalf("expected boom error, got %v", err)
	}
	b3, err := st.ChangeIdempotent(ctx, u1, "owner1@example.com", "k2", func(c *change) error {
		return addProperty(c, 0, PropertyInput{Name: "Building C"})
	})
	if err != nil || len(b3.Properties) != 2 {
		t.Fatalf("retry after failure: err=%v properties=%d", err, len(b3.Properties))
	}

	// Another user can use the same key independently.
	b4, err := st.ChangeIdempotent(ctx, u2, "owner2@example.com", "k1", func(c *change) error {
		return addProperty(c, 0, PropertyInput{Name: "Other Building"})
	})
	if err != nil || len(b4.Properties) != 1 || b4.Properties[0].Name != "Other Building" {
		t.Fatalf("other user with same key: err=%v properties=%+v", err, b4.Properties)
	}
}

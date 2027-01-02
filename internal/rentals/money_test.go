package rentals

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/httpx"
	"github.com/rudnam/rentals/internal/testdb"
)

func TestMoney(t *testing.T) {
	conn := testdb.Open(t)
	ctx := context.Background()
	st := NewStore(conn)
	user := func(email string) int64 {
		var id int64
		if err := conn.QueryRow(`INSERT INTO users (email, password_hash, created_at) VALUES (?, '', ?) RETURNING id`, email, db.Now()).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	me, other := user("me@example.com"), user("other@example.com")
	do := func(u int64, fn func(c *change) error) (Book, error) { return st.Change(ctx, u, "me@example.com", fn) }
	must := func(fn func(c *change) error) Book {
		t.Helper()
		b, err := do(me, fn)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}

	pension := MoneyInput{Kind: "income", Name: " Pension ", Amount: 10651.22, On: "2026-10-31", Monthly: true}
	b := must(func(c *change) error { return addMoney(c, 0, pension) })
	if len(b.Money) != 1 || b.Money[0].Name != "Pension" || !b.Money[0].Monthly {
		t.Fatalf("added %+v", b.Money)
	}
	id := b.Money[0].ID

	// A raise from February leaves the months before as they were.
	pension.Amount, pension.From = 11000, "2027-02"
	b = must(func(c *change) error { return editMoney(c, id, pension) })
	if len(b.Money) != 2 {
		t.Fatalf("raised: %+v", b.Money)
	}
	if old, now := b.Money[0], b.Money[1]; old.Amount != 10651.22 || old.LastMonth != "2027-01" || now.Amount != 11000 || now.On != "2027-02-28" || now.LastMonth != "" {
		t.Errorf("raised: %+v then %+v", old, now)
	}

	// From its first month, it's only corrected.
	pension.Amount, pension.From = 10700, "2026-10"
	if b = must(func(c *change) error { return editMoney(c, id, pension) }); len(b.Money) != 2 || b.Money[0].Amount != 10700 {
		t.Errorf("corrected: %+v", b.Money)
	}

	// Nobody else can see or touch it.
	if b, err := st.Book(ctx, other); err != nil || len(b.Money) != 0 {
		t.Errorf("another account got %+v, %v", b.Money, err)
	}
	for name, fn := range map[string]func(c *change) error{
		"edit":   func(c *change) error { return editMoney(c, id, pension) },
		"remove": func(c *change) error { return removeMoney(c, id, none{}) },
	} {
		var e *httpx.Error
		if _, err := do(other, fn); !errors.As(err, &e) || e.Status != http.StatusNotFound {
			t.Errorf("%s by another account: %v", name, err)
		}
	}

	for name, in := range map[string]MoneyInput{
		"kind":   {Kind: "gift", Name: "A", Amount: 1, On: "2026-12-01"},
		"name":   {Kind: "income", Name: " ", Amount: 1, On: "2026-12-01"},
		"amount": {Kind: "income", Name: "A", On: "2026-12-01"},
		"minus":  {Kind: "income", Name: "A", Amount: -1, On: "2026-12-01"},
		"date":   {Kind: "income", Name: "A", Amount: 1, On: "Dec 1"},
		"last":   {Kind: "income", Name: "A", Amount: 1, On: "2026-12-01", Monthly: true, LastMonth: "2026-11"},
		"from":   {Kind: "income", Name: "A", Amount: 1, On: "2026-12-01", Monthly: true, From: "2026-13"},
	} {
		if _, err := do(me, func(c *change) error { return addMoney(c, 0, in) }); err == nil {
			t.Errorf("a wrong %s was accepted", name)
		}
	}

	// It's in the spreadsheet and the history of changes.
	if _, err := WriteSpreadsheet(b); err != nil {
		t.Error(err)
	}
	if b = must(func(c *change) error { return removeMoney(c, id, none{}) }); len(b.Money) != 1 {
		t.Errorf("removed: %+v", b.Money)
	}
	list, err := st.Changes(ctx, me, 0, "")
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, c := range list.Changes {
		got = append(got, c.What+" "+c.Action+" "+c.Name)
	}
	want := "money removed Pension, money changed Pension, money added Pension, money changed Pension, money added Pension"
	if strings.Join(got, ", ") != want {
		t.Errorf("history %q, want %q", strings.Join(got, ", "), want)
	}
}

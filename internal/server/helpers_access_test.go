package server_test

import (
	"fmt"
	"testing"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/rentals"
)

func TestHelperOpensAnOwnersRecords(t *testing.T) {
	f := &fakeMail{}
	ts := newTestServer(t, withMail(f))
	owner := newLandlord(t, newClient(t, ts), "owner@example.com")
	owner.addUnit("101", "own", 5000, 0)
	helper := newClient(t, ts)
	helper.signup("helper@example.com")

	access := func(c *client, method string, in any) account.Access {
		t.Helper()
		var a account.Access
		if code := c.do(method, "/api/access", in, &a); code != 200 {
			t.Fatalf("%s /api/access: %d", method, code)
		}
		return a
	}
	email := map[string]string{"email": " Helper@Example.com "}
	if a := access(owner.client, "POST", email); len(a.Helpers) != 1 || a.Helpers[0] != "helper@example.com" {
		t.Fatalf("helpers: %v", a.Helpers)
	}
	access(owner.client, "POST", email) // again changes nothing

	var me account.Me
	owner.do("GET", "/api/me", nil, &me)
	var b rentals.Book
	openBook := func(id int64) int {
		helper.headers["X-Account"] = fmt.Sprint(id)
		defer delete(helper.headers, "X-Account")
		b = rentals.Book{}
		return helper.do("GET", "/api/rentals/book", nil, &b)
	}

	// Anyone can sign up with someone else's address: it must be confirmed.
	if a := access(helper, "GET", nil); len(a.Owners) != 0 {
		t.Fatalf("unconfirmed helper sees %v", a.Owners)
	}
	if code := openBook(1); code != 403 {
		t.Fatalf("unconfirmed helper: %d", code)
	}
	if to := helper.open(f.lastLink(t, "helper@example.com")); to != "/app/?email=confirmed" {
		t.Fatalf("confirm: %s", to)
	}

	a := access(helper, "GET", nil)
	if len(a.Owners) != 1 || a.Owners[0].Email != "owner@example.com" {
		t.Fatalf("owners: %v", a.Owners)
	}
	id := a.Owners[0].ID
	if code := openBook(id); code != 200 || len(b.Units) != 1 || b.Units[0].Code != "101" {
		t.Fatalf("open: %d, %d units", code, len(b.Units))
	}
	// Changes go to the owner's records, not the helper's.
	helper.headers["X-Account"] = fmt.Sprint(id)
	if code := helper.do("POST", "/api/rentals/properties", rentals.PropertyInput{Name: "Annex"}, &b); code != 200 {
		t.Fatalf("change: %d", code)
	}
	// The header means nothing outside the records.
	helper.do("GET", "/api/me", nil, &me)
	if me.Email != "helper@example.com" {
		t.Errorf("me: %s", me.Email)
	}
	if a := access(helper, "GET", nil); len(a.Helpers) != 0 {
		t.Errorf("a helper sees the owner's helpers: %v", a.Helpers)
	}
	delete(helper.headers, "X-Account")
	helper.do("GET", "/api/rentals/book", nil, &b)
	if len(b.Properties) != 0 {
		t.Error("the change went to the helper's own records")
	}

	// It goes one way, and not to others.
	owner.headers["X-Account"] = fmt.Sprint(id + 1)
	if code := owner.do("GET", "/api/rentals/book", nil, nil); code != 403 {
		t.Errorf("owner opened the helper's: %d", code)
	}
	delete(owner.headers, "X-Account")

	access(owner.client, "DELETE", map[string]string{"email": "helper@example.com"})
	if code := openBook(id); code != 403 {
		t.Errorf("after removal: %d", code)
	}

	for _, bad := range []string{"owner@example.com", "nonsense"} {
		if code := owner.do("POST", "/api/access", map[string]string{"email": bad}, nil); code != 400 {
			t.Errorf("adding %q: %d", bad, code)
		}
	}
	for i := range 11 {
		want := 200
		if i == 10 {
			want = 400
		}
		if code := owner.do("POST", "/api/access", map[string]string{"email": fmt.Sprintf("h%d@example.com", i)}, nil); code != want {
			t.Errorf("helper %d: %d, want %d", i, code, want)
		}
	}
}

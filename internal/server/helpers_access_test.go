package server_test

import (
	"fmt"
	"io"
	"maps"
	"net/http"
	"slices"
	"testing"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/rentals"
	"github.com/rudnam/rentals/internal/xlsx"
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
	// A download is a link, which can't send the header.
	export := func(c *client, query string) (*http.Response, []xlsx.Sheet) {
		t.Helper()
		resp, err := c.http.Get(c.base + "/api/rentals/export" + query)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		data, _ := io.ReadAll(resp.Body)
		sheets, _ := xlsx.Read(data)
		return resp, sheets
	}
	if resp, sheets := export(helper, fmt.Sprintf("?account=%d", id)); resp.StatusCode != 200 || len(sheets) != 3 || !slices.ContainsFunc(slices.Collect(maps.Values(sheets[0].Cells)), func(c xlsx.Cell) bool { return c.Text == "101 (N5)" }) {
		t.Fatalf("export: %d, %d sheets", resp.StatusCode, len(sheets))
	}
	if resp, _ := export(helper, "?account=999"); resp.StatusCode != 403 {
		t.Fatalf("export of someone else's: %d", resp.StatusCode)
	}
	if _, sheets := export(helper, ""); len(sheets) != 1 { // their own, still empty
		t.Fatalf("own export: %d sheets", len(sheets))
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

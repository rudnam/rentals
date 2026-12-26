package server_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/rentals"
)

func (c *client) changes(query string) rentals.Changes {
	c.t.Helper()
	var out rentals.Changes
	if code := c.do("GET", "/api/rentals/changes"+query, nil, &out); code != 200 {
		c.t.Fatalf("changes%s: %d", query, code)
	}
	return out
}

// lines is the history as text, oldest first.
func lines(list []rentals.Change) []string {
	var out []string
	for _, c := range slices.Backward(list) {
		s := strings.Join(strings.Fields(c.Unit+" "+c.What+" "+c.Action+" "+c.Name), " ")
		for _, f := range c.Fields {
			s += fmt.Sprintf(", %s %s>%s", f.Field, f.From, f.To)
		}
		out = append(out, s)
	}
	return out
}

func TestHistoryOfChanges(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	var seen int64
	// logged checks what was added to the history since it was last called.
	logged := func(want ...string) {
		t.Helper()
		list := l.changes("").Changes
		if i := slices.IndexFunc(list, func(c rentals.Change) bool { return c.ID <= seen }); i >= 0 {
			list = list[:i]
		}
		if len(list) > 0 {
			seen = list[0].ID
		}
		if got := lines(list); !slices.Equal(got, want) {
			t.Errorf("history:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
		}
	}
	logged("month added Nov 11 - Dec 10, starts_on >2026-11-11, ends_on >2026-12-10, cut_off_on >2026-12-19",
		"property added Building, name >Building")

	a := l.addUnit("1A", "billed", 5000, 100)
	logged("1A unit added, code >1A, property >Building, water >billed, rent >5000, extra >0")
	l.read(a, 100, 110)
	logged("1A reading changed Dec '26, present >110")
	l.read(a, 100, 110) // nothing new
	logged()
	l.bill(200)
	logged("bill changed Main, amount 0>200, usage 0>1")

	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 4000, PaidOn: "2026-12-01", Note: "Gcash"})
	logged("1A payment added rent, month >Dec '26, amount >4000, paid_on >2026-12-01, note >Gcash")
	pay := fmt.Sprintf("/payments/%d", l.b.Payments[0].ID)
	l.ok("PUT", pay, rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 4500, PaidOn: "2026-12-02", Note: "Gcash"})
	logged("1A payment changed rent, amount 4000>4500, paid_on 2026-12-01>2026-12-02")
	l.refused(400, "PUT", pay, rentals.PaymentInput{UnitID: a, Kind: "rent", PaidOn: "2026-12-02"})
	logged()

	// What a new month carries over isn't an edit of its own, nor is what a
	// late bill or an old payment changes in it.
	l.ok("POST", "/months", january)
	logged("month added " + l.month().Label + ", starts_on >" + january.StartsOn + ", ends_on >" + january.EndsOn + ", cut_off_on >" + january.CutOffOn)
	l.ok("DELETE", pay, nil)
	logged("1A payment removed rent, month Dec '26>, amount 4500>, paid_on 2026-12-02>, note Gcash>")
	first := l.b.Months[0].ID
	present := 112.0
	l.ok("PUT", fmt.Sprintf("/units/%d/reading", a), rentals.ReadingInput{Previous: 100, Present: &present, MonthID: &first})
	logged("1A reading changed Dec '26, present 110>112")

	l.ok("POST", fmt.Sprintf("/units/%d/move-out", a), rentals.MoveOutInput{Date: "2026-12-20", Reading: 112, RentOwed: 1500})
	logged("1A tenant changed, moved_out >2026-12-20, last_reading >112, rent_owed >1500")
	l.ok("POST", fmt.Sprintf("/units/%d/undo-move", a), nil)
	logged("1A tenant changed, moved_out 2026-12-20>, last_reading 112>")

	in := rentals.UnitInput{Code: "1A", PropertyID: l.b.Properties[0].ID, Water: "billed", Rent: 5000, LeavingOn: new(string)}
	*in.LeavingOn = "2027-01-15"
	l.ok("PUT", fmt.Sprintf("/units/%d", a), in)
	logged("1A tenant changed, leaving_on >2027-01-15")

	b := l.addUnit("2B", "own", 6000, 0)
	l.ok("DELETE", fmt.Sprintf("/units/%d", b), nil)
	l.ok("POST", fmt.Sprintf("/units/%d/restore", b), nil)
	got := lines(l.changes("?unit=2b").Changes)
	eq(t, "2B's entries", len(got), 3)
	eq(t, "removed", strings.HasPrefix(got[1], "2B unit removed, code 2B>"), true)
	eq(t, "restored", strings.HasPrefix(got[2], "2B unit restored, code >2B"), true)
	eq(t, "no such unit", len(l.changes("?unit=zz").Changes), 0)

	// It comes in pages.
	for i := range 101 {
		l.ok("PUT", "/settings", rentals.SettingsInput{WaterProvider: fmt.Sprint("Water ", i)})
	}
	page := l.changes("")
	eq(t, "a page", len(page.Changes), 100)
	eq(t, "more", page.More, true)
	rest := l.changes(fmt.Sprint("?before=", page.Changes[99].ID))
	eq(t, "the last", rest.More, false)
	eq(t, "the next one", lines(rest.Changes[:1])[0], "provider changed, name Manila Water>Water 0")

	// Someone else sees none of it.
	other := newLandlord(t, newClient(t, newTestServer(t)), "bob@example.com")
	eq(t, "another's", len(other.changes("").Changes), 2)
}

func TestHistoryNamesTheHelper(t *testing.T) {
	f := &fakeMail{}
	ts := newTestServer(t, withMail(f))
	owner := newLandlord(t, newClient(t, ts), "owner@example.com")
	bystander := newLandlord(t, newClient(t, ts), "bystander@example.com")
	helper := newClient(t, ts)
	helper.signup("helper@example.com")
	helper.open(f.lastLink(t, "helper@example.com"))
	owner.do("POST", "/api/access", map[string]string{"email": "helper@example.com"}, &account.Access{})
	var a account.Access
	helper.do("GET", "/api/access", nil, &a)
	helper.headers["X-Account"] = fmt.Sprint(a.Owners[0].ID)
	if code := helper.do("PUT", "/api/rentals/settings", rentals.SettingsInput{WaterProvider: "Maynilad"}, nil); code != 200 {
		t.Fatalf("helper's change: %d", code)
	}
	list := owner.changes("").Changes
	eq(t, "by the helper", list[0].By, "helper@example.com")
	eq(t, "by the owner", list[1].By, "owner@example.com")
	eq(t, "the helper sees them", len(helper.changes("").Changes), len(list))
	eq(t, "the bystander's", len(bystander.changes("").Changes), 2)
}

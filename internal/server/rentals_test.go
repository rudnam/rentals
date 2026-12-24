package server_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/rentals"
)

// landlord is a client that keeps the book each change answers with.
type landlord struct {
	*client
	b rentals.Book
}

func newLandlord(t *testing.T, c *client, email string) *landlord {
	t.Helper()
	c.signup(email)
	l := &landlord{client: c}
	l.ok("POST", "/months", rentals.MonthInput{StartsOn: "2026-11-11", EndsOn: "2026-12-10", CutOffOn: "2026-12-19"})
	l.ok("POST", "/properties", rentals.PropertyInput{Name: "Building"})
	return l
}

func (l *landlord) ok(method, path string, in any) {
	l.t.Helper()
	l.b = rentals.Book{}
	if code := l.do(method, "/api/rentals"+path, in, &l.b); code != 200 {
		l.t.Fatalf("%s %s: %d", method, path, code)
	}
}

func (l *landlord) refused(want int, method, path string, in any) {
	l.t.Helper()
	var e struct{ Error string }
	if code := l.do(method, "/api/rentals"+path, in, &e); code != want || e.Error == "" {
		l.t.Errorf("%s %s: %d %q, want %d", method, path, code, e.Error, want)
	}
}

func (l *landlord) month() rentals.Month { return l.b.Months[len(l.b.Months)-1] }

func (l *landlord) addUnit(code, water string, rent, reading float64) int64 {
	l.t.Helper()
	l.ok("POST", "/units", rentals.UnitInput{Code: code, PropertyID: l.b.Properties[0].ID, Water: water, Rent: rent, Reading: reading})
	return l.b.Units[len(l.b.Units)-1].ID
}

func (l *landlord) read(unit int64, previous, present float64) {
	l.t.Helper()
	l.ok("PUT", fmt.Sprintf("/units/%d/reading", unit), rentals.ReadingInput{Previous: previous, Present: &present})
}

func (l *landlord) bill(amount float64) {
	l.t.Helper()
	l.ok("PUT", fmt.Sprintf("/months/%d/bills", l.month().ID), rentals.BillsInput{Bills: []rentals.WaterBill{{Name: "Main", Usage: 1, Amount: amount}}})
}

func (l *landlord) unit(m rentals.Month, id int64) rentals.UnitMonth {
	l.t.Helper()
	for _, u := range m.Units {
		if u.UnitID == id {
			return u
		}
	}
	l.t.Fatalf("unit %d isn't in %s", id, m.Label)
	return rentals.UnitMonth{}
}

func eq[T comparable](t *testing.T, what string, got, want T) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %v, want %v", what, got, want)
	}
}

var january = rentals.MonthInput{StartsOn: "2026-12-11", EndsOn: "2027-01-10", CutOffOn: "2027-01-19"}

func TestMonthlyRound(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	a, b := l.addUnit("1A", "billed", 6000, 100), l.addUnit("1B", "billed", 7000, 50)
	hall := l.addUnit("Hall", "common", 0, 0)
	l.read(a, 100, 106)
	l.read(b, 50, 53)
	l.read(hall, 0, 1)
	l.bill(500)
	m := l.month()
	eq(t, "label", m.Label, "Nov 11 - Dec 10")
	eq(t, "rate", m.Rate, 50.0)
	eq(t, "1A water", l.unit(m, a).WaterCharge.Due, 300.0)
	eq(t, "hall water", l.unit(m, hall).WaterCharge.Due, 0.0)

	// Rounded down by less than a peso still counts as paid; more doesn't.
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "water", Amount: 299.5, PaidOn: "2026-12-15"})
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: b, Kind: "water", Amount: 100, PaidOn: "2026-12-15"})
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 6000, PaidOn: "2026-12-15"})
	eq(t, "1A left", l.unit(l.month(), a).WaterCharge.Left, 0.0)
	eq(t, "1B left", l.unit(l.month(), b).WaterCharge.Left, 50.0)

	// The next month carries over what's unpaid, and keeps the rent it had.
	l.ok("POST", "/months", january)
	eq(t, "overdue items", len(l.b.Overdue), 2)
	rent, water := l.b.Overdue[0], l.b.Overdue[1]
	eq(t, "overdue rent", rent.Left, 7000.0)
	eq(t, "overdue month", rent.Month, "Dec '26")
	eq(t, "overdue water", water.Left, 50.0)
	eq(t, "its note", water.Note, "bal")
	eq(t, "water isn't late until", water.DueBy, january.CutOffOn)
	eq(t, "rent is late", rent.DueBy, "")
	eq(t, "previous reading", l.unit(l.month(), a).Previous, 106.0)
	if l.unit(l.month(), a).Present != nil {
		t.Error("the new month's meter counts as read")
	}
	l.ok("PUT", fmt.Sprintf("/units/%d", a), rentals.UnitInput{Code: "1A", PropertyID: l.b.Properties[0].ID, Water: "billed", Rent: 6500})
	eq(t, "rent before", l.unit(l.b.Months[0], a).Rent, 6000.0)
	eq(t, "rent now", l.unit(l.month(), a).RentCharge.Due, 6500.0)

	// Paying an overdue item in parts settles the month it came from.
	l.refused(400, "POST", "/payments", rentals.PaymentInput{UnitID: b, OverdueID: &water.ID, Amount: 51, PaidOn: "2027-01-02"})
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: b, OverdueID: &water.ID, Amount: 20, PaidOn: "2027-01-02"})
	eq(t, "left of it", l.b.Overdue[1].Left, 30.0)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: b, OverdueID: &water.ID, Amount: 30, PaidOn: "2027-01-03"})
	eq(t, "overdue items", len(l.b.Overdue), 1)
	old := l.unit(l.b.Months[0], b).WaterCharge
	eq(t, "December's water left", old.Left, 0.0)
	eq(t, "paid on", old.PaidOn, "2027-01-03")

	// Undoing works back: the payments, then the month.
	first := l.b.Months[0].ID
	l.refused(400, "DELETE", fmt.Sprintf("/months/%d", l.month().ID), nil)
	l.refused(400, "PUT", fmt.Sprintf("/months/%d", first), january)
	for _, p := range l.b.Payments {
		if p.OverdueID != nil {
			l.ok("DELETE", fmt.Sprintf("/payments/%d", p.ID), nil)
		}
	}
	eq(t, "overdue items again", len(l.b.Overdue), 2)
	l.ok("DELETE", fmt.Sprintf("/months/%d", l.month().ID), nil)
	eq(t, "months", len(l.b.Months), 1)
	eq(t, "overdue items", len(l.b.Overdue), 0)
	eq(t, "1B left", l.unit(l.month(), b).WaterCharge.Left, 50.0)
}

func TestMovingOutAndIn(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	a, b := l.addUnit("1A", "billed", 6000, 100), l.addUnit("1B", "billed", 7000, 0)
	l.read(a, 100, 110)
	l.read(b, 0, 10)
	l.bill(200)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 6000, PaidOn: "2026-12-01"})
	out := fmt.Sprintf("/units/%d/move-out", a)
	in := fmt.Sprintf("/units/%d/move-in", a)
	undo := fmt.Sprintf("/units/%d/undo-move", a)

	l.refused(400, "POST", in, rentals.MoveInInput{Date: "2026-12-05"})
	l.refused(400, "POST", out, rentals.MoveOutInput{Date: "2026-12-05", Reading: 99})
	leaving := rentals.MoveOutInput{Date: "2026-12-05", Reading: 104, WaterOwed: 40}
	l.ok("POST", out, leaving)
	u := l.unit(l.month(), a)
	if u.TenancyID != nil {
		t.Fatal("still has a tenant")
	}
	eq(t, "vacant rent due", u.RentCharge.Due, 0.0)
	eq(t, "vacant water due", u.WaterCharge.Due, 0.0)
	eq(t, "meter still counts", l.month().Usage, 20.0)
	eq(t, "their rent payment shows", u.RentCharge.PaidOn, "2026-12-01")
	eq(t, "left owing", l.b.Overdue[0].Left, 40.0)
	l.refused(400, "POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 1, PaidOn: "2026-12-05"})

	// Undo puts them back as they were.
	l.ok("POST", undo, nil)
	eq(t, "overdue after undo", len(l.b.Overdue), 0)
	eq(t, "rent left after undo", l.unit(l.month(), a).RentCharge.Left, 0.0)
	l.refused(400, "POST", undo, nil)

	// The next tenant pays from their own first reading, and part of a month.
	l.ok("POST", out, leaving)
	half := 3000.0
	l.refused(400, "POST", in, rentals.MoveInInput{Date: "2026-12-08", Reading: 103})
	l.ok("POST", in, rentals.MoveInInput{Date: "2026-12-08", Reading: 106, Rent: 6500, FirstRent: &half})
	u = l.unit(l.month(), a)
	eq(t, "their usage", u.BilledUsage, 4.0)
	eq(t, "their water", u.WaterCharge.Due, 40.0)
	eq(t, "their first rent", u.RentCharge.Left, 3000.0)
	if *l.b.Overdue[0].TenancyID == *u.TenancyID {
		t.Error("the old balance is now the new tenant's")
	}
	l.refused(400, "DELETE", fmt.Sprintf("/units/%d", a), nil) // it has overdue

	l.ok("POST", "/months", january)
	eq(t, "next month's rent", l.unit(l.month(), a).RentCharge.Due, 6500.0)
	l.refused(400, "POST", undo, nil)

	// A vacant unit carries nothing over.
	l.ok("POST", fmt.Sprintf("/units/%d/move-out", b), rentals.MoveOutInput{Date: "2026-12-20", Reading: 10})
	before := len(l.b.Overdue)
	l.read(a, 110, 111)
	l.ok("POST", "/months", rentals.MonthInput{StartsOn: "2027-01-11", EndsOn: "2027-02-10", CutOffOn: "2027-02-19"})
	eq(t, "new overdue items", len(l.b.Overdue)-before, 1) // 1A's rent
}

func TestMeterReplacedAndUnitRemoved(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	a := l.addUnit("1A", "billed", 6000, 100)
	five := 5.0
	l.ok("PUT", fmt.Sprintf("/units/%d/reading", a), rentals.ReadingInput{Previous: 0, Present: &five, ReplacedUsage: 3})
	eq(t, "usage over both meters", l.month().Usage, 8.0)
	path := fmt.Sprintf("/units/%d", a)
	l.refused(400, "POST", "/units", rentals.UnitInput{Code: "1a", PropertyID: l.b.Properties[0].ID, Water: "own"})
	l.refused(400, "DELETE", fmt.Sprintf("/properties/%d", l.b.Properties[0].ID), nil)
	l.ok("DELETE", path, nil)
	eq(t, "units this month", len(l.month().Units), 0)
	l.ok("POST", path+"/restore", nil)
	eq(t, "units this month", len(l.month().Units), 1)
}

// Every id of someone else's is a 404, whatever the change.
func TestRentalsAreIsolated(t *testing.T) {
	ts := newTestServer(t)
	l := newLandlord(t, newClient(t, ts), "alice@example.com")
	unit := l.addUnit("1A", "billed", 6000, 0)
	l.ok("POST", "/overdue", rentals.OverdueInput{UnitID: unit, Kind: "rent", Month: "Jan '26", Amount: 5})
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: unit, Kind: "rent", Amount: 1, PaidOn: "2026-12-01"})
	overdue, payment, property, month := l.b.Overdue[0].ID, l.b.Payments[0].ID, l.b.Properties[0].ID, l.month().ID

	bob := newLandlord(t, newClient(t, ts), "bob@example.com")
	pay := rentals.PaymentInput{UnitID: unit, Kind: "rent", Amount: 1, PaidOn: "2026-12-01"}
	for _, r := range []struct {
		method, path string
		in           any
	}{
		{"PUT", fmt.Sprintf("/properties/%d", property), rentals.PropertyInput{Name: "x"}},
		{"DELETE", fmt.Sprintf("/properties/%d", property), nil},
		{"PUT", fmt.Sprintf("/units/%d", unit), rentals.UnitInput{Code: "x"}},
		{"DELETE", fmt.Sprintf("/units/%d", unit), nil},
		{"POST", fmt.Sprintf("/units/%d/restore", unit), nil},
		{"PUT", fmt.Sprintf("/units/%d/reading", unit), rentals.ReadingInput{}},
		{"POST", fmt.Sprintf("/units/%d/move-out", unit), rentals.MoveOutInput{Date: "2026-12-01"}},
		{"POST", fmt.Sprintf("/units/%d/move-in", unit), rentals.MoveInInput{Date: "2026-12-01"}},
		{"POST", fmt.Sprintf("/units/%d/undo-move", unit), nil},
		{"PUT", fmt.Sprintf("/months/%d", month), january},
		{"DELETE", fmt.Sprintf("/months/%d", month), nil},
		{"PUT", fmt.Sprintf("/months/%d/bills", month), rentals.BillsInput{Bills: []rentals.WaterBill{{Name: "x"}}}},
		{"POST", fmt.Sprintf("/months/%d/slips-printed", month), nil},
		{"POST", "/payments", pay},
		{"PUT", fmt.Sprintf("/payments/%d", payment), pay},
		{"DELETE", fmt.Sprintf("/payments/%d", payment), nil},
		{"POST", "/overdue", rentals.OverdueInput{UnitID: unit, Kind: "rent", Month: "x", Amount: 1}},
		{"PUT", fmt.Sprintf("/overdue/%d", overdue), rentals.OverdueInput{Kind: "rent", Month: "x", Amount: 1}},
		{"DELETE", fmt.Sprintf("/overdue/%d", overdue), nil},
	} {
		bob.refused(404, r.method, r.path, r.in)
	}
	bob.refused(400, "POST", "/units", rentals.UnitInput{Code: "x", PropertyID: property, Water: "own"})
	bob.ok("GET", "/book", nil)
	eq(t, "bob's units", len(bob.b.Units), 0)
	l.ok("GET", "/book", nil)
	eq(t, "alice's payments", len(l.b.Payments), 1)
}

// Accounts from before the book keep their units, readings and payments.
func TestMigrationKeepsOldRecords(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(ctx, filepath.Join(t.TempDir(), "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	first, err := os.ReadFile("../db/migrations/001_init.sql")
	if err != nil {
		t.Fatal(err)
	}
	old := string(first) + `
CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at DATETIME);
INSERT INTO schema_migrations (version) VALUES (1);
INSERT INTO users (id, email, password_hash, created_at) VALUES (1, 'a@example.com', 'x', '2026-01-01');
INSERT INTO units (id, user_id, code, property_group, has_water_meter, base_rent, parking_fee, move_in_date, sort_order, created_at) VALUES
	(1, 1, 'BA-1A', 'ba-water', 1, 6000, 500, 'Oct 4', 1, '2026-01-01'),
	(2, 1, 'Service', 'ba-water', 1, 0, 0, '', 2, '2026-01-01'),
	(3, 1, 'Lh-A', 'lh', 0, 7500, 0, '', 3, '2026-01-01');
INSERT INTO billing_periods (id, user_id, label, cut_off_date, mw_1a_amount, mw_2a_amount, created_at) VALUES
	(1, 1, 'Oct 11 - Nov 10', 'Nov 19', 100, 0, '2026-11-11'), (2, 1, 'Nov 11 - Dec 10', 'Dec 19', 300, 200, '2026-12-11');
INSERT INTO water_readings (user_id, period_id, unit_id, prev_reading, present_reading, paid_date, paid_amount) VALUES
	(1, 1, 1, 0, 5, 'Nov 27', 100), (1, 2, 1, 5, 13, '', 0), (1, 2, 2, 0, 2, '', 0);
INSERT INTO rent_payments (user_id, unit_id, period_label, paid_date, paid_amount, updated_at) VALUES
	(1, 1, 'Current', 'Nov 27', 6500, '2026-11-27'), (1, 3, 'Current', 'Dec 15', 7500, '2026-12-15');
INSERT INTO overdue_items (user_id, unit_id, kind, period_label, amount, paid_at, created_at) VALUES
	(1, 1, 'rent', 'Jul ''26', 6500, NULL, '2026-12-01'), (1, 1, 'rent', 'Jun ''26', 6500, '2026-12-01', '2026-12-01');`
	if _, err := conn.ExecContext(ctx, old); err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(ctx, conn); err != nil {
		t.Fatal(err)
	}
	b, err := rentals.NewStore(conn).Book(ctx, 1)
	if err != nil {
		t.Fatal(err)
	}
	l := &landlord{client: &client{t: t}, b: b}
	eq(t, "properties", len(b.Properties), 2)
	eq(t, "first property", b.Properties[0].Name, "Bagong Anyo 1A–4F")
	eq(t, "1A's floor", b.Units[0].Section, "1st floor")
	eq(t, "service meter", b.Units[1].Water, "common")
	eq(t, "bills", len(l.month().Bills), 4)
	eq(t, "rate", l.month().Rate, 50.0)
	eq(t, "1A water", l.unit(l.month(), 1).WaterCharge.Left, 400.0)
	eq(t, "1A water before", l.unit(b.Months[0], 1).WaterCharge.Left, 0.0)
	eq(t, "1A rent before", l.unit(b.Months[0], 1).RentCharge.PaidOn, "Nov 27")
	eq(t, "1A rent now", l.unit(l.month(), 1).RentCharge.Left, 6500.0)
	eq(t, "Lh-A rent now", l.unit(l.month(), 3).RentCharge.Left, 0.0)
	eq(t, "overdue", len(b.Overdue), 1)
	eq(t, "its tenant", *b.Overdue[0].TenancyID, *l.unit(l.month(), 1).TenancyID)
}

func TestImportRefusesOtherFiles(t *testing.T) {
	c := newClient(t, newTestServer(t))
	if code := c.do("POST", "/api/rentals/import?check=1", "not a spreadsheet", nil); code != 401 {
		t.Errorf("signed out: %d", code)
	}
	c.signup("a@example.com")
	var e struct{ Error string }
	if code := c.do("POST", "/api/rentals/import?check=1", "not a spreadsheet", &e); code != 400 || e.Error == "" {
		t.Errorf("not a spreadsheet: %d %q", code, e.Error)
	}
}

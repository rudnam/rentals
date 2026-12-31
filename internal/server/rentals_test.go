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
	eq(t, "rent isn't late until", rent.DueBy, "2026-12-31")
	eq(t, "previous reading", l.unit(l.month(), a).Previous, 106.0)
	if l.unit(l.month(), a).Present != nil {
		t.Error("the new month's meter counts as read")
	}
	l.ok("PUT", fmt.Sprintf("/units/%d", a), rentals.UnitInput{Code: "1A", PropertyID: l.b.Properties[0].ID, Water: "billed", Rent: 6500})
	eq(t, "rent before", l.unit(l.b.Months[0], a).Rent, 6000.0)
	eq(t, "rent now", l.unit(l.month(), a).RentCharge.Due, 6500.0)

	// Paying an overdue item in parts settles the month it came from.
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

// What people really pay: rounded, for several things at once, or ahead.
func TestOnePaymentForSeveralThings(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	a := l.addUnit("1A", "billed", 6000, 0)
	l.read(a, 0, 10)
	l.bill(441.47)
	pay := func(amount float64, items ...rentals.PaymentItem) {
		t.Helper()
		l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Items: items, Amount: amount, PaidOn: "2026-12-20", Note: " gcash "})
	}
	rent, water := rentals.PaymentItem{Kind: "rent"}, rentals.PaymentItem{Kind: "water"}
	charges := func(month int) (rent, water rentals.Charge) {
		u := l.unit(l.b.Months[month], a)
		return u.RentCharge, u.WaterCharge
	}

	// Last month's water, rounded down, with this month's rent and ₱500 more.
	l.ok("POST", "/months", january)
	old, bill := l.b.Overdue[0], l.b.Overdue[1]
	eq(t, "the bill", bill.Left, 441.47)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, OverdueID: &bill.ID, Amount: 441, PaidOn: "2026-12-20"})
	eq(t, "rounded down, items left", len(l.b.Overdue), 1)
	l.ok("DELETE", fmt.Sprintf("/payments/%d", l.b.Payments[0].ID), nil)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, OverdueID: &bill.ID, Amount: 442, PaidOn: "2026-12-20"})
	eq(t, "rounded up, payments", len(l.b.Payments), 1)
	eq(t, "rounded up, items left", len(l.b.Overdue), 1)
	l.ok("DELETE", fmt.Sprintf("/payments/%d", l.b.Payments[0].ID), nil)

	pay(12941, rentals.PaymentItem{OverdueID: &bill.ID}, rentals.PaymentItem{OverdueID: &old.ID}, rent)
	eq(t, "payments", len(l.b.Payments), 3)
	eq(t, "note", l.b.Payments[0].Note, "gcash")
	eq(t, "overdue items", len(l.b.Overdue), 0)
	r, _ := charges(1)
	eq(t, "paid with the extra", r.Paid, 6499.53)
	l.refused(400, "POST", "/payments", rentals.PaymentInput{UnitID: a, Items: []rentals.PaymentItem{rent, rent}, Amount: 1, PaidOn: "2026-12-20"})
	pay(100, water) // before it's billed

	// The extra counts toward the next month, which paying its rent starts.
	february := rentals.MonthInput{StartsOn: "2027-01-11", EndsOn: "2027-02-10", CutOffOn: "2027-02-19"}
	l.read(a, 10, 12)
	l.bill(300)
	_, w := charges(1)
	eq(t, "water left after paying ahead", w.Left, 200.0)
	l.refused(400, "POST", "/payments", rentals.PaymentInput{UnitID: a, Items: []rentals.PaymentItem{water}, Next: &february, Amount: 200, PaidOn: "2027-01-12"})
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Items: []rentals.PaymentItem{water}, Next: &february, Amount: 5700.47, PaidOn: "2027-01-12"})
	eq(t, "months", len(l.b.Months), 3)
	eq(t, "nothing carried over", len(l.b.Overdue), 0)
	r, _ = charges(2)
	eq(t, "rent credit", r.Credit, 499.53)
	eq(t, "rent left", r.Left, 0.0)

	// A past month's payment can be corrected: what it was short is owed.
	var extra rentals.Payment
	for _, p := range l.b.Payments {
		if p.Kind == "rent" && p.OverdueID == nil && p.MonthID == l.b.Months[1].ID {
			extra = p
		}
	}
	path := fmt.Sprintf("/payments/%d", extra.ID)
	l.ok("PUT", path, rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 5000, PaidOn: "2026-12-20"})
	eq(t, "now owed for January", l.b.Overdue[0].Left, 1000.0)
	r, _ = charges(2)
	eq(t, "February without the credit", r.Left, 499.53)
	l.ok("PUT", path, rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: extra.Amount, PaidOn: "2026-12-20"})
	eq(t, "put back, owed", len(l.b.Overdue), 0)
	r, _ = charges(2)
	eq(t, "put back, February", r.Left, 0.0)
	l.ok("DELETE", path, nil)
	eq(t, "removed, owed for January", l.b.Overdue[0].Left, 6000.0)
}

// Rent for the new month can come before the old one's meters are read.
func TestWaterFinishedAfterTheNextMonthStarts(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	a, b := l.addUnit("1A", "billed", 6000, 100), l.addUnit("1B", "billed", 0, 50)
	first := l.month().ID
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Next: &january, Items: []rentals.PaymentItem{{Kind: "rent"}}, Amount: 12000, PaidOn: "2026-12-11"})
	eq(t, "nothing owed yet", len(l.b.Overdue), 0)
	read := func(unit int64, previous, present float64) {
		t.Helper()
		l.ok("PUT", fmt.Sprintf("/units/%d/reading", unit), rentals.ReadingInput{Previous: previous, Present: &present, MonthID: &first})
	}
	bill := func(amount float64) {
		t.Helper()
		l.ok("PUT", fmt.Sprintf("/months/%d/bills", first), rentals.BillsInput{Bills: []rentals.WaterBill{{Name: "Main", Usage: 9, Amount: amount}}})
	}
	read(a, 100, 106)
	read(b, 50, 53)
	bill(450)
	eq(t, "water to collect", len(l.b.Overdue), 2)
	eq(t, "1A's", l.b.Overdue[0].Left+l.b.Overdue[1].Left, 450.0)
	eq(t, "due by", l.b.Overdue[0].DueBy, january.CutOffOn)
	eq(t, "January starts from", l.unit(l.month(), a).Previous, 106.0)
	bill(900)
	eq(t, "after correcting the bill", l.b.Overdue[0].Left+l.b.Overdue[1].Left, 900.0)
	bill(0)
	eq(t, "without the bill", len(l.b.Overdue), 0)

	l.ok("POST", "/months", rentals.MonthInput{StartsOn: "2027-01-11", EndsOn: "2027-02-10", CutOffOn: "2027-02-19"})
	l.refused(400, "PUT", fmt.Sprintf("/months/%d/bills", first), rentals.BillsInput{Bills: []rentals.WaterBill{{Name: "Main", Amount: 1}}})
}

func TestRentChangesAndLateMoveIns(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	a := l.addUnit("1A", "own", 5000, 0)
	raise := rentals.UnitInput{Code: "1A", PropertyID: l.b.Properties[0].ID, Water: "own", Rent: 5500}
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 5000, PaidOn: "2026-12-01"})
	l.ok("PUT", fmt.Sprintf("/units/%d", a), raise)
	eq(t, "left of the paid month", l.unit(l.month(), a).RentCharge.Left, 0.0)
	eq(t, "the unit's rent", l.b.Units[0].Rent, 5500.0)

	// Someone who comes after the month has ended owes nothing for it.
	l.ok("POST", fmt.Sprintf("/units/%d/move-out", a), rentals.MoveOutInput{Date: "2026-12-12"})
	l.ok("POST", fmt.Sprintf("/units/%d/move-in", a), rentals.MoveInInput{Date: "2026-12-15", Rent: 5500})
	eq(t, "a late mover's rent", l.unit(l.month(), a).RentCharge.Due, 0.0)
	l.ok("POST", "/months", january)
	eq(t, "nothing carried over", len(l.b.Overdue), 0)
	eq(t, "next month's rent", l.unit(l.month(), a).RentCharge.Due, 5500.0)
}

func TestDepositPaidWithTheFirstRent(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	l.ok("POST", "/units", rentals.UnitInput{Code: "2C", PropertyID: l.b.Properties[0].ID, Water: "own", Vacant: true})
	id := l.b.Units[0].ID
	l.ok("POST", fmt.Sprintf("/units/%d/move-in", id), rentals.MoveInInput{Date: "2026-12-01", Rent: 7500, Deposit: "7,500"})
	eq(t, "deposit to pay", l.b.Tenancies[0].DepositLeft, 7500.0)
	both := []rentals.PaymentItem{{Kind: "rent"}, {Kind: "deposit"}}
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: id, Items: both, Amount: 15000, PaidOn: "2026-12-01"})
	eq(t, "deposit left", l.b.Tenancies[0].DepositLeft, 0.0)
	c := l.unit(l.month(), id).RentCharge
	eq(t, "rent paid", c.Paid, 7500.0)
	l.refused(400, "POST", "/payments", rentals.PaymentInput{UnitID: id, Kind: "deposit", Amount: 100, PaidOn: "2026-12-01"})
	l.ok("POST", "/months", january)
	eq(t, "none of it is next month's rent", l.unit(l.month(), id).RentCharge.Left, 7500.0)
}

func TestDepositPaidAfterMovingIn(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	id := l.addUnit("3D", "own", 7500, 0)
	pay := func(amount float64, next *rentals.MonthInput, kinds ...string) rentals.PaymentInput {
		in := rentals.PaymentInput{UnitID: id, Amount: amount, PaidOn: "2026-12-13", Next: next}
		for _, k := range kinds {
			in.Items = append(in.Items, rentals.PaymentItem{Kind: k})
		}
		return in
	}
	held := func(want string) {
		t.Helper()
		eq(t, "deposit held", l.b.Tenancies[0].Deposit, want)
		eq(t, "deposit left", l.b.Tenancies[0].DepositLeft, 0.0)
	}
	undo := func() {
		t.Helper()
		l.ok("DELETE", fmt.Sprintf("/payments/%d", l.b.Payments[len(l.b.Payments)-1].ID), nil)
	}
	edit := func(deposit string) {
		t.Helper()
		u := l.b.Units[0]
		l.ok("PUT", fmt.Sprintf("/units/%d", id), rentals.UnitInput{Code: u.Code, PropertyID: u.PropertyID, Water: u.Water, Rent: u.Rent, Deposit: deposit})
	}

	// On its own, it's none of the rent, and undoing it leaves nothing behind,
	// even once the unit was saved with it.
	l.ok("POST", "/payments", pay(7500, nil, "deposit"))
	held("7,500")
	eq(t, "rent left", l.unit(l.month(), id).RentCharge.Left, 7500.0)
	l.refused(400, "POST", "/payments", pay(100, nil, "deposit"))
	edit("7,500")
	undo()
	held("")

	// With the rent, it gets what that leaves, whichever comes first.
	l.refused(400, "POST", "/payments", pay(7500, nil, "deposit", "rent"))
	l.ok("POST", "/payments", pay(12500, nil, "deposit", "rent"))
	held("5,000")
	eq(t, "rent left", l.unit(l.month(), id).RentCharge.Left, 0.0)
	undo() // both: they were received together
	held("")
	eq(t, "rent left", l.unit(l.month(), id).RentCharge.Left, 7500.0)
	l.ok("POST", "/payments", pay(7500, nil, "rent"))

	// One typed in isn't counted twice, unless more was paid.
	edit("7,500")
	l.ok("POST", "/payments", pay(5000, nil, "deposit"))
	held("7,500")
	undo()
	l.ok("POST", "/payments", pay(8000, nil, "deposit"))
	held("8,000")
	undo()
	held("7,500")

	// With the next month's rent, that comes first too.
	l.ok("POST", "/payments", pay(15500, &january, "deposit"))
	held("8,000")
	eq(t, "January's rent left", l.unit(l.month(), id).RentCharge.Left, 0.0)
	eq(t, "nothing carried over", len(l.b.Overdue), 0)
}

func TestDeletedPaymentGoesBackInItsMonth(t *testing.T) {
	c := newClient(t, newTestServer(t))
	l := newLandlord(t, c, "alice@example.com")
	a := l.addUnit("1F", "own", 7500, 0)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 7500, PaidOn: "2026-12-04", Note: "GCash"})
	l.ok("POST", "/months", january)
	was := l.b.Payments[0]
	l.ok("DELETE", fmt.Sprintf("/payments/%d", was.ID), nil)
	eq(t, "owed from December", l.b.Overdue[0].Left, 7500.0)

	part := rentals.PaymentPart{Amount: 7500, MonthID: was.MonthID, TenancyID: was.TenancyID, PaymentItem: rentals.PaymentItem{Kind: "rent"}}
	back := func(part rentals.PaymentPart) rentals.PaymentInput {
		return rentals.PaymentInput{UnitID: a, PaidOn: "2026-12-04", Note: "GCash", Parts: []rentals.PaymentPart{part}}
	}
	l.ok("POST", "/payments", back(part))
	is := l.b.Payments[0]
	eq(t, "its month", is.MonthID, was.MonthID)
	eq(t, "its note", is.Note, "GCash")
	eq(t, "nothing owed from December", len(l.b.Overdue), 0)
	eq(t, "January's rent left", l.unit(l.month(), a).RentCharge.Left, 7500.0)

	// Only in a month, for a tenant and toward a debt of the unit.
	none := int64(999)
	for _, wrong := range []func(part *rentals.PaymentPart){
		func(part *rentals.PaymentPart) { part.MonthID = none },
		func(part *rentals.PaymentPart) { part.TenancyID = &none },
		func(part *rentals.PaymentPart) { part.OverdueID = &none },
	} {
		part := part
		wrong(&part)
		l.refused(404, "POST", "/payments", back(part))
	}
	part.Kind = "gift"
	l.refused(400, "POST", "/payments", back(part))
}

// Rent and water received together are corrected, deleted and put back as one.
func TestReceivedTogether(t *testing.T) {
	c := newClient(t, newTestServer(t))
	l := newLandlord(t, c, "alice@example.com")
	a := l.addUnit("1A", "billed", 5000, 100)
	b := l.addUnit("1B", "own", 4000, 0)
	l.read(a, 100, 110)
	l.bill(900)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: b, Kind: "rent", Amount: 4000, PaidOn: "2026-12-03"})
	l.ok("POST", "/months", january)
	water := l.b.Overdue[1].ID
	eq(t, "the water owed", l.b.Overdue[1].Kind, "water")
	l.ok("POST", "/payments", rentals.PaymentInput{
		UnitID: a, Amount: 5900, PaidOn: "2026-12-12", Items: []rentals.PaymentItem{{Kind: "rent"}, {OverdueID: &water}},
	})
	alone, rent, bill := l.b.Payments[0], l.b.Payments[1], l.b.Payments[2]
	eq(t, "on its own", alone.PaidWith, nil)
	eq(t, "the first part", rent.PaidWith, nil)
	eq(t, "the second part", *bill.PaidWith, rent.ID)

	// The day is both's, and each part has its amount.
	l.ok("PUT", fmt.Sprintf("/payments/%d", bill.ID), rentals.PaymentInput{
		PaidOn: "2026-12-14", Parts: []rentals.PaymentPart{{ID: rent.ID, Amount: 4500}, {ID: bill.ID, Amount: 900}},
	})
	eq(t, "the rent's day", l.b.Payments[1].PaidOn, "2026-12-14")
	eq(t, "the water's day", l.b.Payments[2].PaidOn, "2026-12-14")
	eq(t, "the other unit's day", l.b.Payments[0].PaidOn, "2026-12-03")
	eq(t, "rent left", l.unit(l.month(), a).RentCharge.Left, 500.0)
	l.refused(404, "PUT", fmt.Sprintf("/payments/%d", bill.ID), rentals.PaymentInput{
		PaidOn: "2026-12-14", Parts: []rentals.PaymentPart{{ID: alone.ID, Amount: 1}},
	})
	l.refused(400, "PUT", fmt.Sprintf("/payments/%d", bill.ID), rentals.PaymentInput{
		PaidOn: "2026-12-14", Parts: []rentals.PaymentPart{{ID: rent.ID}, {ID: bill.ID, Amount: 900}},
	})

	l.ok("DELETE", fmt.Sprintf("/payments/%d", rent.ID), nil)
	eq(t, "payments left", len(l.b.Payments), 1)
	eq(t, "rent left", l.unit(l.month(), a).RentCharge.Left, 5000.0)
	eq(t, "debts", len(l.b.Overdue), 2)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, PaidOn: "2026-12-14", Parts: []rentals.PaymentPart{
		{Amount: 4500, MonthID: rent.MonthID, TenancyID: rent.TenancyID, PaymentItem: rentals.PaymentItem{Kind: "rent"}},
		{Amount: 900, MonthID: bill.MonthID, TenancyID: bill.TenancyID, PaymentItem: rentals.PaymentItem{Kind: "water", OverdueID: &water}},
	}})
	eq(t, "together again", *l.b.Payments[2].PaidWith, l.b.Payments[1].ID)
	eq(t, "rent left", l.unit(l.month(), a).RentCharge.Left, 500.0)
	eq(t, "debts", len(l.b.Overdue), 1)
}

// A part-paid debt that won't be paid goes away, and what was paid stays.
func TestPartPaidDebtRemoved(t *testing.T) {
	c := newClient(t, newTestServer(t))
	l := newLandlord(t, c, "alice@example.com")
	a := l.addUnit("1A", "own", 5000, 0)
	l.ok("POST", "/overdue", rentals.OverdueInput{UnitID: a, Kind: "rent", Month: "Aug '26", Amount: 3000})
	debt := l.b.Overdue[0].ID
	path := fmt.Sprintf("/overdue/%d", debt)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, OverdueID: &debt, Amount: 1000, PaidOn: "2026-12-01"})
	l.ok("DELETE", path, nil)
	eq(t, "debts", len(l.b.Overdue), 0)
	eq(t, "the payment", l.b.Payments[0].Amount, 1000.0)
	// As undoing it does.
	l.ok("PUT", path, rentals.OverdueInput{UnitID: a, Kind: "rent", Month: "Aug '26", Amount: 2000})
	eq(t, "left again", l.b.Overdue[0].Left, 2000.0)
	eq(t, "in all", l.b.Overdue[0].Amount, 3000.0)
}

// A new rent starts in the month the owner says, paid or not.
func TestNewRentStartsWhenSaid(t *testing.T) {
	c := newClient(t, newTestServer(t))
	l := newLandlord(t, c, "alice@example.com")
	a := l.addUnit("1A", "own", 5000, 0)
	set := func(rent float64, from string) {
		t.Helper()
		l.ok("PUT", fmt.Sprintf("/units/%d", a), rentals.UnitInput{Code: "1A", PropertyID: l.b.Properties[0].ID, Water: "own", Rent: rent, RentFrom: from})
	}
	set(5500, "next_month")
	eq(t, "this month's", l.unit(l.month(), a).RentCharge.Due, 5000.0)
	eq(t, "the new rent", l.b.Units[0].Rent, 5500.0)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 5000, PaidOn: "2026-12-01"})
	set(5600, "this_month")
	eq(t, "left of this month's", l.unit(l.month(), a).RentCharge.Left, 600.0)
	set(5700, "next_month")
	l.ok("POST", "/months", january)
	eq(t, "January's", l.unit(l.month(), a).RentCharge.Due, 5700.0)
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

// Planning to leave changes nothing else: they stay, and owe, until moved out.
func TestLeavingOn(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	id := l.addUnit("1A", "own", 6000, 0)
	path := fmt.Sprintf("/units/%d", id)
	in := func(movedIn string, leaving *string) rentals.UnitInput {
		return rentals.UnitInput{Code: "1A", PropertyID: l.b.Properties[0].ID, Water: "own", Rent: 6000, MovedIn: movedIn, LeavingOn: leaving}
	}
	date := func(s string) *string { return &s }
	is := func(want string) {
		t.Helper()
		eq(t, "leaving on", l.b.Tenancies[0].LeavingOn, want)
		eq(t, "rent left", l.unit(l.month(), id).RentCharge.Left, 6000.0)
	}

	is("")
	l.ok("PUT", path, in("2026-03-13", date("2026-12-31")))
	is("2026-12-31")
	l.ok("PUT", path, in("2026-03-13", nil)) // from an app that doesn't know of it
	is("2026-12-31")
	edit := in("2026-03-13", date("soon"))
	l.refused(400, "PUT", path, edit)
	edit.LeavingOn = date("2026-03-12")
	l.refused(400, "PUT", path, edit)
	edit.MovedIn, edit.LeavingOn = "March", date("2026-03-12") // free text has no order
	l.ok("PUT", path, edit)
	is("2026-03-12")
	l.ok("PUT", path, in("2026-03-13", date("")))
	is("")

	// Taking back a move-out brings the plan back too.
	l.ok("PUT", path, in("2026-03-13", date("2026-12-31")))
	l.ok("POST", path+"/move-out", rentals.MoveOutInput{Date: "2026-12-30"})
	eq(t, "left on", l.b.Tenancies[0].MovedOut, "2026-12-30")
	l.ok("POST", path+"/undo-move", nil)
	is("2026-12-31")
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
		{"POST", "/payments", rentals.PaymentInput{UnitID: unit, PaidOn: "2026-12-01", Parts: []rentals.PaymentPart{{Amount: 1, MonthID: month, PaymentItem: rentals.PaymentItem{Kind: "rent"}}}}},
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
	var settled string
	if err := conn.QueryRowContext(ctx, `SELECT GROUP_CONCAT(period_label) FROM overdue_items WHERE settled = 1`).Scan(&settled); err != nil {
		t.Fatal(err)
	}
	eq(t, "paid without a record", settled, "Jun '26")
}

// A month a spreadsheet says is paid, but not when, can be given the date.
func TestDateForAPaidMonth(t *testing.T) {
	ts, conn := newTestServerDB(t)
	c := newClient(t, ts)
	c.signup("alice@example.com")
	in := rentals.Import{Units: []rentals.ImportUnit{{Code: "1C", Property: "Building", Water: "own"}, {Code: "1D", Property: "Building", Water: "own"}}}
	for i, m := range []rentals.MonthInput{
		{StartsOn: "2026-09-11", EndsOn: "2026-10-10", CutOffOn: "2026-10-19"},
		{StartsOn: "2026-10-11", EndsOn: "2026-11-10", CutOffOn: "2026-11-19"},
		{StartsOn: "2026-11-11", EndsOn: "2026-12-10", CutOffOn: "2026-12-19"},
	} {
		paid := []rentals.ImportPayment{{Kind: "rent", Amount: 6000, PaidOn: m.EndsOn}}
		month := rentals.ImportMonth{MonthInput: m, Bills: []rentals.WaterBill{{Name: "Main"}}, Units: []rentals.ImportUnitMonth{{Code: "1C", Rent: 6000, Payments: paid}, {Code: "1D", Rent: 6000, Payments: paid}}}
		if i == 1 {
			month.Units[0].Payments = nil
		}
		in.Months = append(in.Months, month)
	}
	var user int64
	if err := conn.QueryRow(`SELECT id FROM users`).Scan(&user); err != nil {
		t.Fatal(err)
	}
	b, err := rentals.NewStore(conn).Import(context.Background(), user, "alice@example.com", in, false)
	if err != nil {
		t.Fatal(err)
	}
	l := &landlord{client: c, b: b}
	id, other := b.Units[0].ID, b.Units[1].ID
	november := func() rentals.Charge { return l.unit(l.b.Months[1], id).RentCharge }
	undated := func(when string) {
		t.Helper()
		if got := november(); got.UndatedID == nil || got.PaidOn != "" || got.Left != 0 {
			t.Fatalf("%s: %+v", when, got)
		}
		eq(t, when+", debts", len(l.b.Overdue), 0)
	}
	undated("imported")
	if got := l.unit(b.Months[1], other).RentCharge; got.UndatedID != nil {
		t.Errorf("one with a date: %+v", got)
	}

	pay := rentals.PaymentInput{UnitID: id, OverdueID: november().UndatedID, Amount: 6000, PaidOn: "2026-10-05"}
	more, wrong := pay, pay
	more.Amount, wrong.UnitID = 6001, other
	l.refused(400, "POST", "/payments", more)
	l.refused(404, "POST", "/payments", wrong)

	// It was received in the month of its date, for the one it paid.
	l.ok("POST", "/payments", pay)
	p := l.b.Payments[len(l.b.Payments)-1]
	eq(t, "received in", p.MonthID, l.b.Months[0].ID)
	eq(t, "for", p.OverdueMonth, "Nov '26")
	eq(t, "paid on", november().PaidOn, "2026-10-05")
	if november().UndatedID != nil {
		t.Error("it can be given a date twice")
	}

	// Correcting or deleting it never makes a debt of a month that was paid.
	path := fmt.Sprintf("/payments/%d", p.ID)
	l.ok("PUT", path, rentals.PaymentInput{Amount: 5000, PaidOn: "2026-10-20"})
	eq(t, "corrected", november().PaidOn, "2026-10-20")
	eq(t, "debts", len(l.b.Overdue), 0)
	l.ok("DELETE", path, nil)
	undated("deleted")

	// Deleted, it can be put back.
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: id, PaidOn: "2026-10-20", Parts: []rentals.PaymentPart{{
		Amount: 5000, MonthID: p.MonthID, TenancyID: p.TenancyID, PaymentItem: rentals.PaymentItem{OverdueID: p.OverdueID, Kind: "rent"},
	}}})
	eq(t, "put back", november().PaidOn, "2026-10-20")
	eq(t, "debts", len(l.b.Overdue), 0)
}

// Rent paid for several months at once has that date in each.
func TestPaidAheadHasItsDate(t *testing.T) {
	l := newLandlord(t, newClient(t, newTestServer(t)), "alice@example.com")
	a := l.addUnit("1A", "own", 6000, 0)
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: a, Kind: "rent", Amount: 20000, PaidOn: "2026-12-04"})
	l.ok("POST", "/months", january)
	l.ok("POST", "/months", rentals.MonthInput{StartsOn: "2027-01-11", EndsOn: "2027-02-10", CutOffOn: "2027-02-19"})
	eq(t, "February", l.unit(l.month(), a).RentCharge.PaidOn, "2026-12-04")
	l.ok("POST", "/months", rentals.MonthInput{StartsOn: "2027-02-11", EndsOn: "2027-03-10", CutOffOn: "2027-03-19"})
	march := l.unit(l.month(), a).RentCharge
	eq(t, "January", l.unit(l.b.Months[1], a).RentCharge.PaidOn, "2026-12-04")
	eq(t, "March left", march.Left, 4000.0)
	eq(t, "March, part paid", march.PaidOn, "")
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

// A unit for short stays has no tenant or rent, only what comes in.
func TestShortStays(t *testing.T) {
	ts, conn := newTestServerDB(t)
	l := newLandlord(t, newClient(t, ts), "stays@example.com")
	yes, no := true, false
	in := rentals.UnitInput{Code: "Suite", PropertyID: l.b.Properties[0].ID, Water: "billed", Rent: 9000, ShortStays: &yes}
	l.ok("POST", "/units", in)
	id := l.b.Units[0].ID
	um := l.unit(l.month(), id)
	if u := l.b.Units[0]; !u.ShortStays || u.Rent != 0 || u.Water != "common" || !um.ShortStays || um.TenancyID != nil || len(l.b.Tenancies) != 0 {
		t.Fatalf("unit: %+v %+v", u, um)
	}
	pay := func(amount float64, on string) {
		t.Helper()
		l.ok("POST", "/payments", rentals.PaymentInput{UnitID: id, Kind: "rent", Amount: amount, PaidOn: on, Note: "2 nights"})
	}
	pay(2400, "2026-11-14")
	pay(4150, "2026-11-22")
	c := l.unit(l.month(), id).RentCharge
	eq(t, "received", c, rentals.Charge{Paid: 6550, PaidOn: "2026-11-22"})

	// Nothing is carried over, and a late entry counts in the month of its date.
	l.ok("POST", "/months", january)
	eq(t, "overdue", len(l.b.Overdue), 0)
	eq(t, "January so far", l.unit(l.month(), id).RentCharge.Paid, 0.0)
	pay(1000, "2026-12-08")
	pay(3000, "2027-01-02")
	eq(t, "December", l.unit(l.b.Months[0], id).RentCharge.Paid, 7550.0)
	eq(t, "January", l.unit(l.month(), id).RentCharge.Paid, 3000.0)
	last := l.b.Payments[len(l.b.Payments)-1]
	l.ok("PUT", fmt.Sprintf("/payments/%d", last.ID), rentals.PaymentInput{Amount: 3000, PaidOn: "2026-12-31"})
	eq(t, "moved to December", l.unit(l.b.Months[0], id).RentCharge.Paid, 10550.0)

	// One recorded in the period of its date, before rent went by calendar
	// month, counts in that month too, and keeps the period from being deleted.
	if _, err := conn.Exec(`UPDATE payments SET period_id = ? WHERE id = ?`, l.month().ID, last.ID); err != nil {
		t.Fatal(err)
	}
	l.ok("GET", "/book", nil)
	eq(t, "still December", l.unit(l.b.Months[0], id).RentCharge.Paid, 10550.0)
	eq(t, "not January", l.unit(l.month(), id).RentCharge.Paid, 0.0)
	l.refused(400, "DELETE", fmt.Sprintf("/months/%d", l.month().ID), nil)
	l.ok("PUT", fmt.Sprintf("/payments/%d", last.ID), rentals.PaymentInput{Amount: 3000, PaidOn: "2026-12-31"})

	// It can't have a tenant until it's monthly, which waits for a month
	// without such payments. An app that doesn't know short stays keeps them.
	l.refused(400, "POST", fmt.Sprintf("/units/%d/move-in", id), rentals.MoveInInput{Date: "2026-12-12", Rent: 9000})
	in.ShortStays = nil
	l.ok("PUT", fmt.Sprintf("/units/%d", id), in)
	eq(t, "still short stays", l.b.Units[0].ShortStays, true)
	pay(500, "2027-01-03")
	in.ShortStays = &no
	l.refused(400, "PUT", fmt.Sprintf("/units/%d", id), in)
	l.ok("DELETE", fmt.Sprintf("/payments/%d", l.b.Payments[len(l.b.Payments)-1].ID), nil)
	l.ok("PUT", fmt.Sprintf("/units/%d", id), in)
	l.ok("POST", fmt.Sprintf("/units/%d/move-in", id), rentals.MoveInInput{Date: "2026-12-12", Rent: 9000})
	eq(t, "rent due", l.unit(l.month(), id).RentCharge.Due, 9000.0)
	eq(t, "December keeps its payments", l.unit(l.b.Months[0], id).RentCharge.Paid, 10550.0)
	in.ShortStays = &yes
	l.refused(400, "PUT", fmt.Sprintf("/units/%d", id), in)
}

// A short-stays unit added in a later month still places payments by their date
// in earlier months, creating the missing month rows as needed.
func TestShortStaysEarlierMonth(t *testing.T) {
	ts, conn := newTestServerDB(t)
	l := newLandlord(t, newClient(t, ts), "stays-earlier@example.com")
	l.ok("POST", "/months", january)
	yes := true
	in := rentals.UnitInput{Code: "Ph502", PropertyID: l.b.Properties[0].ID, Water: "own", ShortStays: &yes}
	l.ok("POST", "/units", in)
	id := l.b.Units[0].ID

	// Recording a December payment creates Ph502's December row instead of falling back to January.
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: id, Kind: "rent", Amount: 5000, PaidOn: "2026-12-20"})
	eq(t, "December", l.unit(l.b.Months[0], id).RentCharge.Paid, 5000.0)
	eq(t, "January", l.unit(l.month(), id).RentCharge.Paid, 0.0)

	// Editing a January payment to a December date moves it to December.
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: id, Kind: "rent", Amount: 3000, PaidOn: "2027-01-05"})
	eq(t, "January after pay", l.unit(l.month(), id).RentCharge.Paid, 3000.0)
	p := l.b.Payments[len(l.b.Payments)-1]
	l.ok("PUT", fmt.Sprintf("/payments/%d", p.ID), rentals.PaymentInput{Amount: 3000, PaidOn: "2026-12-28"})
	eq(t, "December after edit", l.unit(l.b.Months[0], id).RentCharge.Paid, 8000.0)
	eq(t, "January after edit", l.unit(l.month(), id).RentCharge.Paid, 0.0)

	// Even an existing payment stored in January with a December date is shown
	// in December when the unit had no December row yet.
	in.Code = "Ph503"
	l.ok("POST", "/units", in)
	id2 := l.b.Units[1].ID
	l.ok("POST", "/payments", rentals.PaymentInput{UnitID: id2, Kind: "rent", Amount: 4200, PaidOn: "2027-01-10"})
	p2 := l.b.Payments[len(l.b.Payments)-1]
	if _, err := conn.Exec(`UPDATE payments SET paid_on = '2026-12-15' WHERE id = ?`, p2.ID); err != nil {
		t.Fatal(err)
	}
	l.ok("GET", "/book", nil)
	eq(t, "Ph503 placed in December", l.unit(l.b.Months[0], id2).RentCharge.Paid, 4200.0)
	eq(t, "Ph503 not in January", l.unit(l.month(), id2).RentCharge.Paid, 0.0)
}

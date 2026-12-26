package rentals_test

import (
	"context"
	"testing"

	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/rentals"
	"github.com/rudnam/rentals/internal/testdb"
)

func read(v float64) *float64 { return &v }

// records are three months of two units with an in-house meter.
func records() rentals.Import {
	bill := func(amount float64) []rentals.WaterBill {
		return []rentals.WaterBill{{Name: "Main", Usage: 10, Amount: amount}}
	}
	return rentals.Import{
		Units: []rentals.ImportUnit{
			{Code: "101", Property: "Sunrise", Water: "billed", MovedIn: "2020-01-05"},
			{Code: "102", Property: "Sunrise", Water: "billed"},
		},
		Months: []rentals.ImportMonth{
			{
				MonthInput: rentals.MonthInput{StartsOn: "2026-01-01", EndsOn: "2026-01-31", CutOffOn: "2026-02-10"},
				Bills:      bill(100),
				Units: []rentals.ImportUnitMonth{
					{Code: "101", Rent: 1000, Previous: 0, Present: read(4), Payments: []rentals.ImportPayment{{Kind: "rent", Amount: 1000, PaidOn: "2026-01-20"}}},
					{Code: "102", Rent: 2000, Previous: 50, Present: read(56)},
				},
			},
			{
				MonthInput: rentals.MonthInput{StartsOn: "2026-02-01", EndsOn: "2026-02-28", CutOffOn: "2026-03-10"},
				Bills:      bill(200),
				Units: []rentals.ImportUnitMonth{
					{Code: "101", Rent: 1100, Previous: 4, Present: read(9), Payments: []rentals.ImportPayment{{Kind: "water", Amount: 40, PaidOn: "2026-02-05"}}},
					{Code: "102", Rent: 2000, Previous: 56, Present: read(61), Payments: []rentals.ImportPayment{{Kind: "rent", Amount: 2500, PaidOn: "2026-02-06"}}},
				},
			},
			{
				MonthInput: rentals.MonthInput{StartsOn: "2026-03-01", EndsOn: "2026-03-31", CutOffOn: "2026-04-10"},
				Bills:      bill(300),
				Units: []rentals.ImportUnitMonth{
					{Code: "101", Rent: 1100, Previous: 9, Present: read(14), MovedOut: "2026-03-02", MovedIn: "2026-03-05", Deposit: "1,100"},
					{Code: "102", Rent: 2000, Previous: 0, Present: read(5)}, // a new meter
				},
			},
		},
		Overdue: []rentals.ImportOverdue{
			{Code: "102", Kind: "rent", Month: "Jan '26", Amount: 1500, Note: "bal"},
			{Code: "102", Kind: "rent", Month: "Dec '24", Amount: 2000},
		},
	}
}

func TestImport(t *testing.T) {
	ctx := context.Background()
	conn := testdb.Open(t)
	var user int64
	if err := conn.QueryRow(`INSERT INTO users (email, password_hash, created_at) VALUES ('a@example.com', '', ?) RETURNING id`, db.Now()).Scan(&user); err != nil {
		t.Fatal(err)
	}
	st := rentals.NewStore(conn)

	// A mistake anywhere leaves the account as it was.
	wrong := records()
	wrong.Months[2].Units[0].Code = "103"
	if _, err := st.Import(ctx, user, "owner@example.com", wrong, false); err == nil {
		t.Fatal("imported an unknown unit")
	}
	if b, _ := st.Book(ctx, user); len(b.Months) != 0 || len(b.Properties) != 0 {
		t.Fatalf("a failed import left %d months, %d properties", len(b.Months), len(b.Properties))
	}

	// Only checking answers with the book, and saves nothing.
	if b, err := st.Import(ctx, user, "owner@example.com", records(), true); err != nil || len(b.Units) != 2 {
		t.Fatalf("check: %d units, %v", len(b.Units), err)
	}
	if b, _ := st.Book(ctx, user); len(b.Units) != 0 {
		t.Fatal("checking saved something")
	}

	b, err := st.Import(ctx, user, "owner@example.com", records(), false)
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Months) != 3 || len(b.Units) != 2 || len(b.Payments) != 4 {
		t.Fatalf("months %d, units %d, payments %d", len(b.Months), len(b.Units), len(b.Payments))
	}
	if first := b.Months[0].Units[0]; first.Rent != 1000 || first.WaterCharge.Due != 40 || first.WaterCharge.Left != 0 || first.WaterCharge.PaidOn != "2026-02-05" {
		t.Errorf("January, 101: %+v", first)
	}
	// Not listed as overdue, so February's rent is settled, without a payment.
	if feb := b.Months[1].Units[0].RentCharge; feb.Due != 1100 || feb.Left != 0 || feb.Paid != 0 || feb.PaidOn != "" || feb.UndatedID == nil {
		t.Errorf("February's rent, 101: %+v", feb)
	}
	// The new tenant has all of the month's water; the new meter starts at 0.
	last := b.Months[2]
	if last.Usage != 10 || last.Units[0].WaterCharge.Due != 150 || last.Units[1].WaterCharge.Due != 150 {
		t.Errorf("March: %+v", last)
	}
	if n := len(b.Tenancies); n != 3 || b.Tenancies[2].MovedIn != "2026-03-05" || b.Tenancies[0].MovedOut != "2026-03-02" {
		t.Errorf("tenancies: %+v", b.Tenancies)
	}
	left := map[string]float64{}
	for _, o := range b.Overdue {
		left[o.Month] = o.Left
	}
	if len(b.Overdue) != 2 || left["Jan '26"] != 1500 || left["Dec '24"] != 2000 {
		t.Errorf("overdue: %+v", b.Overdue)
	}

	if _, err := st.Import(ctx, user, "owner@example.com", records(), false); err == nil {
		t.Error("imported over existing records")
	}
}

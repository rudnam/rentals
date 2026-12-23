package rentals

import "context"

// Seed is a book to start an account with: the demo's (internal/demo).
type Seed struct {
	Month MonthInput
	Bills []WaterBill
	Units []SeedUnit
}

type SeedUnit struct {
	UnitInput
	Property   string // by name; made when first used
	Present    *float64
	RentPaid   float64
	RentPaidOn string
	Overdue    []OverdueInput
}

// Seed fills an empty account, through the same changes the owner makes.
func (s *Store) Seed(ctx context.Context, userID int64, seed Seed) error {
	return s.inTx(ctx, func(q *Queries) error {
		do := func(fn func(c *change) error) error {
			b, err := loadBook(ctx, q, userID)
			if err != nil {
				return err
			}
			return fn(&change{Queries: q, ctx: ctx, user: userID, book: b})
		}
		err := do(func(c *change) error { return startMonth(c, 0, seed.Month) })
		if err != nil {
			return err
		}
		if err := do(func(c *change) error { return setBills(c, c.book.latest().ID, BillsInput{Bills: seed.Bills}) }); err != nil {
			return err
		}
		properties := map[string]int64{}
		for _, u := range seed.Units {
			if properties[u.Property] == 0 {
				if err := do(func(c *change) error { return addProperty(c, 0, PropertyInput{Name: u.Property}) }); err != nil {
					return err
				}
				if err := do(func(c *change) error {
					properties[u.Property] = c.book.Properties[len(c.book.Properties)-1].ID
					return nil
				}); err != nil {
					return err
				}
			}
			u.PropertyID = properties[u.Property]
			if err := do(func(c *change) error { return addUnit(c, 0, u.UnitInput) }); err != nil {
				return err
			}
			if err := do(func(c *change) error {
				id := c.book.Units[len(c.book.Units)-1].ID
				if u.Present != nil {
					if err := enterReading(c, id, ReadingInput{Previous: u.Reading, Present: u.Present}); err != nil {
						return err
					}
				}
				if u.RentPaid > 0 {
					if err := recordPayment(c, 0, PaymentInput{UnitID: id, Kind: kindRent, Amount: u.RentPaid, PaidOn: u.RentPaidOn}); err != nil {
						return err
					}
				}
				for _, o := range u.Overdue {
					o.UnitID = id
					if err := addOverdue(c, 0, o); err != nil {
						return err
					}
				}
				return nil
			}); err != nil {
				return err
			}
		}
		return nil
	})
}

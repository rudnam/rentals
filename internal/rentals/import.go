package rentals

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/rudnam/rentals/internal/db"
)

// Import is records kept elsewhere to start an account with: what a
// spreadsheet says, once read (sheet.go).
type Import struct {
	Units  []ImportUnit
	Months []ImportMonth // oldest first
	// Overdue is everything still owed from before the last month. Whatever
	// else the months leave unpaid was paid without a record of it, so it is
	// marked settled, with no payment made up.
	Overdue []ImportOverdue
	// Notes are what the owner should check.
	Notes []string
}

type ImportUnit struct {
	Code       string
	Property   string // by name; made when first used
	Section    string
	Water      string
	ExtraLabel string
	ShortStays bool
	// The tenant in the unit's first month.
	Vacant  bool
	MovedIn string
	Deposit string
}

type ImportMonth struct {
	MonthInput
	Bills []WaterBill
	Units []ImportUnitMonth
}

type ImportUnitMonth struct {
	Code     string
	Rent     float64
	Extra    float64
	Previous float64
	Present  *float64
	// MovedOut is the date a tenant left this month, and MovedIn the next
	// one's. When both are set, the month's water is all the new tenant's.
	MovedOut string
	MovedIn  string
	Deposit  string
	Payments []ImportPayment
}

// ImportPayment pays rent for its month, then for earlier ones; or water for
// earlier months, as that is paid the month after. Nothing pays what Overdue
// says is still owed.
type ImportPayment struct {
	Kind string
	// Amount is 0 when only the date is known: then it paid last month's water.
	Amount float64
	PaidOn string
}

type ImportOverdue struct {
	Code   string
	Kind   string
	Month  string
	Amount float64
	Note   string
}

// Import fills an account that has no units yet, through the same changes the
// owner makes. It is all or nothing; with check, it is nothing, and the book is
// what would have been saved.
func (s *Store) Import(ctx context.Context, userID int64, by string, in Import, check bool) (Book, error) {
	var out Book
	err := s.inTx(ctx, func(q *Queries) error {
		im := importer{q: q, ctx: ctx, user: userID, in: in, ids: map[string]int64{}, owed: map[debt]ImportOverdue{}}
		if err := im.run(); err != nil {
			return err
		}
		b, err := loadBook(ctx, q, userID)
		if err != nil {
			return err
		}
		out = b.Book
		if check {
			return errCheck
		}
		return q.logOne(ctx, CreateChangeParams{UserID: userID, MadeAt: db.Now(), MadeBy: by, What: "import", Action: "added"}, []ChangeField{})
	})
	if errors.Is(err, errCheck) {
		err = nil
	}
	return out, err
}

var errCheck = errors.New("only checking")

type importer struct {
	q    *Queries
	ctx  context.Context
	user int64
	in   Import
	ids  map[string]int64 // units by code
	owed map[debt]ImportOverdue
}

type debt struct {
	unit        int64
	kind, month string
}

// do makes changes on a freshly loaded book.
func (im *importer) do(fn func(c *change) error) error {
	b, err := loadBook(im.ctx, im.q, im.user)
	if err != nil {
		return err
	}
	return fn(&change{Queries: im.q, ctx: im.ctx, user: im.user, book: b})
}

func (im *importer) run() error {
	if len(im.in.Months) == 0 {
		return bad("There are no months to import.")
	}
	if err := im.do(im.clear); err != nil {
		return err
	}
	for i, m := range im.in.Months {
		if err := im.month(i, m); err != nil {
			return fmt.Errorf("month ending %s: %w", m.EndsOn, err)
		}
	}
	return im.do(im.reconcile)
}

// clear makes sure there is nothing to overwrite. A first month that was
// started, with nothing in it, is replaced.
func (im *importer) clear(c *change) error {
	if len(c.book.unitRows) > 0 || len(c.book.Properties) > 0 || len(c.book.Months) > 1 {
		return bad("This account already has records, so nothing was imported.")
	}
	for _, m := range c.book.Months {
		if err := c.DeletePeriod(c.ctx, DeletePeriodParams{ID: m.ID, UserID: c.user}); err != nil {
			return err
		}
	}
	return nil
}

func (im *importer) month(i int, m ImportMonth) error {
	if err := im.do(func(c *change) error { return startMonth(c, 0, m.MonthInput) }); err != nil {
		return err
	}
	if err := im.do(func(c *change) error { return setBills(c, c.book.latest().ID, BillsInput{Bills: m.Bills}) }); err != nil {
		return err
	}
	if err := im.addUnits(m, i == len(im.in.Months)-1); err != nil {
		return err
	}
	// One step at a time for every unit, each on a fresh book.
	steps := []func(c *change, id int64, u ImportUnitMonth) error{
		im.terms,
		func(c *change, id int64, u ImportUnitMonth) error {
			if u.MovedOut == "" {
				return nil
			}
			last := u.Previous
			if u.MovedIn == "" && u.Present != nil {
				last = *u.Present
			}
			return moveOut(c, id, MoveOutInput{Date: u.MovedOut, Reading: last})
		},
		func(c *change, id int64, u ImportUnitMonth) error {
			if u.MovedIn == "" {
				return nil
			}
			label := c.book.unitRows[id].ExtraLabel
			return moveIn(c, id, MoveInInput{Date: u.MovedIn, Reading: u.Previous, Rent: u.Rent, Extra: u.Extra, ExtraLabel: label, Deposit: u.Deposit, DepositPaid: true})
		},
		im.payments,
	}
	for _, step := range steps {
		if err := im.do(func(c *change) error {
			for _, u := range m.Units {
				id := im.ids[u.Code]
				if id == 0 {
					return bad("%s isn't one of the units.", u.Code)
				}
				if err := step(c, id, u); err != nil {
					return fmt.Errorf("%s: %w", u.Code, err)
				}
			}
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}

// addUnits adds the units the month is the first to have.
func (im *importer) addUnits(m ImportMonth, last bool) error {
	has := map[string]bool{}
	for _, u := range m.Units {
		has[u.Code] = true
	}
	for _, u := range im.in.Units {
		if !has[u.Code] || im.ids[u.Code] != 0 {
			continue
		}
		if err := im.do(func(c *change) error {
			for _, p := range c.book.Properties {
				if strings.EqualFold(p.Name, u.Property) {
					return nil
				}
			}
			return addProperty(c, 0, PropertyInput{Name: u.Property})
		}); err != nil {
			return err
		}
		if err := im.do(func(c *change) error {
			var property int64
			for _, p := range c.book.Properties {
				if strings.EqualFold(p.Name, u.Property) {
					property = p.ID
				}
			}
			return addUnit(c, 0, UnitInput{
				Code: u.Code, PropertyID: property, Section: u.Section, Water: u.Water,
				ExtraLabel: u.ExtraLabel, ShortStays: &u.ShortStays, Vacant: u.Vacant, MovedIn: u.MovedIn, Deposit: u.Deposit,
			})
		}); err != nil {
			return fmt.Errorf("%s: %w", u.Code, err)
		}
		if err := im.do(func(c *change) error {
			im.ids[u.Code] = c.book.Units[len(c.book.Units)-1].ID
			return nil
		}); err != nil {
			return err
		}
	}
	for _, o := range im.in.Overdue {
		if id := im.ids[o.Code]; id != 0 {
			im.owed[debt{id, o.Kind, o.Month}] = o
		} else if last {
			return bad("%s isn't one of the units.", o.Code)
		}
	}
	return nil
}

// terms sets the month's rent and meter reading.
func (im *importer) terms(c *change, id int64, u ImportUnitMonth) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
	if err := notNegative(u.Rent, u.Extra); err != nil {
		return err
	}
	if err := c.SetUnitRent(c.ctx, SetUnitRentParams{
		ID: id, UserID: c.user, BaseRent: u.Rent, ParkingFee: u.Extra, ExtraLabel: c.book.unitRows[id].ExtraLabel,
	}); err != nil {
		return err
	}
	if err := c.setTenant(m, um, um.TenancyID, u.Rent, u.Extra); err != nil {
		return err
	}
	if um.Water == waterOwn {
		return nil
	}
	return enterReading(c, id, ReadingInput{Previous: u.Previous, Present: u.Present})
}

func (im *importer) payments(c *change, id int64, u ImportUnitMonth) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
	for _, p := range u.Payments {
		if um.ShortStays {
			if err := recordPayment(c, 0, PaymentInput{UnitID: id, Kind: p.Kind, Amount: p.Amount, PaidOn: p.PaidOn}); err != nil {
				return err
			}
			continue
		}
		rest := p.Amount
		// pay puts as much as it can towards one month.
		pay := func(month string, left float64, overdue *int64) error {
			amount := round2(min(rest, left-im.owed[debt{id, p.Kind, month}].Amount))
			if amount <= 0 {
				return nil
			}
			rest -= amount
			return recordPayment(c, 0, PaymentInput{UnitID: id, OverdueID: overdue, Kind: p.Kind, Amount: amount, PaidOn: p.PaidOn})
		}
		if p.Kind == kindRent {
			if um.TenancyID == nil {
				continue
			}
			if err := pay(m.name(), um.RentCharge.Due, nil); err != nil {
				return err
			}
		}
		// Water pays the oldest first; rent more than a month's, the latest.
		earlier := slices.Clone(c.book.Overdue)
		if p.Kind == kindRent || p.Amount == 0 {
			slices.Reverse(earlier)
		}
		for _, o := range earlier {
			// A former tenant's debts aren't the next one's.
			if o.UnitID != id || o.Kind != p.Kind || (u.MovedIn == "" && !same(o.TenancyID, um.TenancyID)) {
				continue
			}
			if p.Amount == 0 {
				rest = o.Left
			}
			if err := pay(o.Month, o.Left, &o.ID); err != nil {
				return err
			}
			if p.Amount == 0 {
				break
			}
		}
	}
	return nil
}

// reconcile makes what is owed at the end match in.Overdue.
func (im *importer) reconcile(c *change) error {
	for _, o := range c.book.Overdue {
		k := debt{o.UnitID, o.Kind, o.Month}
		want, ok := im.owed[k]
		if !ok {
			at := sql.NullTime{Time: db.Now(), Valid: true}
			if err := c.SettleOverdueItem(c.ctx, SettleOverdueItemParams{ID: o.ID, UserID: c.user, PaidAt: at}); err != nil {
				return err
			}
			continue
		}
		if err := editOverdue(c, o.ID, OverdueInput{Kind: o.Kind, Month: o.Month, Amount: want.Amount, Note: want.Note}); err != nil {
			return err
		}
		delete(im.owed, k)
	}
	for _, o := range im.in.Overdue { // in the order given
		k := debt{im.ids[o.Code], o.Kind, o.Month}
		if _, left := im.owed[k]; !left {
			continue
		}
		if err := addOverdue(c, 0, OverdueInput{UnitID: k.unit, Kind: o.Kind, Month: o.Month, Amount: o.Amount, Note: o.Note}); err != nil {
			return fmt.Errorf("%s: %w", o.Code, err)
		}
	}
	return nil
}

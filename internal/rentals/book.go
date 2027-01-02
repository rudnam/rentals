package rentals

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"math"
	"slices"
	"strings"
	"time"
)

const (
	waterOwn    = "own"
	waterBilled = "billed"
	waterCommon = "common"

	kindWater = "water"
	kindRent  = "rent"
	// A tenant's security deposit, which only payments are for.
	kindDeposit = "deposit"

	originMonth   = "month"
	originMoveOut = "move-out"

	defaultProvider = "Manila Water"
)

func round2(v float64) float64 { return math.Round(v*100) / 100 }

// book is the Book with what the changes also need to know.
type book struct {
	Book
	unitRows    map[int64]ListUnitsRow
	tenancyRows map[int64]ListTenanciesRow
	overdueRows map[int64]ListOverdueItemsRow
	monthRows   map[[2]int64]ListUnitMonthsRow // by period and unit
	paid        map[int64]float64              // by overdue item
	deposits    map[int64]float64              // paid, by tenancy
	ahead       map[payer]float64              // paid too much so far, while months are worked out
	aheadOn     map[payer]string               // and when

	// The same payments and overdue items by where each month looks for them.
	monthPayments map[[2]int64][]Payment // by period and unit, not those for overdue items
	stored        map[int64]bool         // periods with payments, as recorded (see placeStays)
	unitOverdue   map[int64][]ListOverdueItemsRow
	overduePaidOn map[int64]string // the last payment's date
}

// payer is a tenant's rent or water.
type payer struct {
	tenancy int64
	kind    string
}

// loadBook reads everything of one user's and works out usage, rates and
// what each tenant owes.
func loadBook(ctx context.Context, q *Queries, userID int64) (*book, error) {
	b := &book{
		unitRows:    map[int64]ListUnitsRow{},
		tenancyRows: map[int64]ListTenanciesRow{},
		overdueRows: map[int64]ListOverdueItemsRow{},
		monthRows:   map[[2]int64]ListUnitMonthsRow{},
		paid:        map[int64]float64{},
		deposits:    map[int64]float64{},
		ahead:       map[payer]float64{},
		aheadOn:     map[payer]string{},

		monthPayments: map[[2]int64][]Payment{},
		stored:        map[int64]bool{},
		unitOverdue:   map[int64][]ListOverdueItemsRow{},
		overduePaidOn: map[int64]string{},
	}
	b.Properties, b.Units, b.Tenancies = []Property{}, []Unit{}, []Tenancy{}
	b.Months, b.Overdue, b.Payments = []Month{}, []OverdueItem{}, []Payment{}
	b.Money = []MoneyItem{}

	provider, err := q.GetWaterProvider(ctx, userID)
	if errors.Is(err, sql.ErrNoRows) {
		provider, err = defaultProvider, nil
	}
	if err != nil {
		return nil, err
	}
	b.WaterProvider = provider

	properties, err := q.ListProperties(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, r := range properties {
		b.Properties = append(b.Properties, Property{ID: r.ID, Name: r.Name})
	}

	units, err := q.ListUnits(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, r := range units {
		b.unitRows[r.ID] = r
		b.Units = append(b.Units, Unit{
			ID: r.ID, Code: r.Code, PropertyID: r.PropertyID.Int64, Section: r.Section, Water: r.Water,
			Rent: r.BaseRent, Extra: r.ParkingFee, ExtraLabel: r.ExtraLabel, Notes: r.Notes, ShortStays: r.ShortStays != 0,
		})
	}

	tenancies, err := q.ListTenancies(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, r := range tenancies {
		b.tenancyRows[r.ID] = r
		b.Tenancies = append(b.Tenancies, Tenancy{ID: r.ID, UnitID: r.UnitID, MovedIn: r.MovedIn, MovedOut: r.MovedOut, LeavingOn: r.LeavingOn, Deposit: r.Deposit, DepositLeft: r.DepositDue, LastReading: ptrFloat(r.EndReading), LastMonthID: ptr(r.EndPeriodID)})
	}

	overdue, err := q.ListOverdueItems(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, r := range overdue {
		b.overdueRows[r.ID] = r
		b.unitOverdue[r.UnitID] = append(b.unitOverdue[r.UnitID], r)
	}
	payments, err := q.ListPayments(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, r := range payments {
		p := Payment{
			ID: r.ID, UnitID: r.UnitID, MonthID: r.PeriodID, TenancyID: ptr(r.TenancyID), OverdueID: ptr(r.OverdueID),
			Kind: r.Kind, Amount: r.Amount, PaidOn: r.PaidOn, Note: r.Note, PaidWith: ptr(r.PaidWith),
		}
		if r.Kind == kindDeposit {
			b.deposits[r.TenancyID.Int64] = round2(b.deposits[r.TenancyID.Int64] + r.Amount)
			for i := range b.Tenancies {
				if t := &b.Tenancies[i]; t.ID == r.TenancyID.Int64 {
					t.DepositLeft = remaining(t.DepositLeft, r.Amount)
				}
			}
		}
		b.stored[r.PeriodID] = true
		if r.OverdueID.Valid {
			b.paid[r.OverdueID.Int64] += r.Amount
			b.overduePaidOn[r.OverdueID.Int64] = r.PaidOn
			p.OverdueMonth = b.overdueRows[r.OverdueID.Int64].PeriodLabel
		} else {
			at := [2]int64{r.PeriodID, r.UnitID}
			b.monthPayments[at] = append(b.monthPayments[at], p)
		}
		b.Payments = append(b.Payments, p)
	}
	for i := range b.Tenancies {
		// The deposit held is what was typed in or what was paid, if that's more.
		t := &b.Tenancies[i]
		typed := depositAmount(t.Deposit)
		if paid := b.deposits[t.ID]; paid > typed && (typed > 0 || t.Deposit == "") {
			t.Deposit = strings.TrimPrefix(pesos(paid), "₱")
		}
	}
	for _, r := range overdue {
		if left := b.overdueLeft(r.ID); left > 0 {
			b.Overdue = append(b.Overdue, OverdueItem{
				ID: r.ID, UnitID: r.UnitID, TenancyID: ptr(r.TenancyID), Kind: r.Kind, Month: r.PeriodLabel,
				Amount: r.Amount, Left: left, Note: r.Note,
			})
		}
	}

	money, err := q.ListMoneyItems(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, r := range money {
		b.Money = append(b.Money, MoneyItem{
			ID: r.ID, Kind: r.Kind, Name: r.Name, Amount: r.Amount, On: r.HappenedOn,
			Monthly: r.Monthly != 0, LastMonth: r.LastMonth, Note: r.Note,
		})
	}

	if err := b.loadMonths(ctx, q, userID); err != nil {
		return nil, err
	}
	for i := range b.Overdue {
		b.Overdue[i].DueBy = b.dueBy(&b.Overdue[i])
	}
	return b, nil
}

// dueBy is the last day to pay what a month left unpaid, or empty: for rent
// the last day of its calendar month, and for water, billed once the period is
// over, the next one's cut-off.
func (b *book) dueBy(o *OverdueItem) string {
	r := b.overdueRows[o.ID]
	if r.Origin == originMoveOut {
		return ""
	}
	for i := 1; i < len(b.Months); i++ {
		if m := &b.Months[i-1]; r.ChargePeriodID.Int64 == m.ID || o.Month == m.Name {
			if o.Kind == kindRent {
				return m.rentDueBy()
			}
			return b.Months[i].CutOffOn
		}
	}
	return ""
}

func (b *book) loadMonths(ctx context.Context, q *Queries, userID int64) error {
	periods, err := q.ListPeriods(ctx, userID)
	if err != nil {
		return err
	}
	at := map[int64]int{}
	for i, r := range periods {
		at[r.ID] = i
		b.Months = append(b.Months, Month{
			ID: r.ID, Label: r.Label, StartsOn: r.StartsOn, EndsOn: r.EndsOn, CutOffOn: r.CutOffDate,
			SlipsPrinted: r.SlipsPrinted != 0, Bills: []WaterBill{}, Units: []UnitMonth{},
		})
	}
	bills, err := q.ListWaterBills(ctx, userID)
	if err != nil {
		return err
	}
	for _, r := range bills {
		m := &b.Months[at[r.PeriodID]]
		m.Bills = append(m.Bills, WaterBill{Name: r.Name, Usage: r.Usage, Amount: r.Amount})
		m.TotalBill += r.Amount
	}
	rows, err := q.ListUnitMonths(ctx, userID)
	if err != nil {
		return err
	}
	for _, r := range rows {
		b.monthRows[[2]int64{r.PeriodID, r.UnitID}] = r
	}
	b.placeStays()
	for i := range b.Months {
		m := &b.Months[i]
		m.Name = m.name()
		m.TotalBill = round2(m.TotalBill)
		// In the units' order, without those removed by then.
		for _, u := range b.Units {
			r, ok := b.monthRows[[2]int64{m.ID, u.ID}]
			if removed := b.unitRows[u.ID].RemovedPeriodID; !ok || removed.Valid && m.ID >= removed.Int64 {
				continue
			}
			um := UnitMonth{
				UnitID: u.ID, TenancyID: ptr(r.TenancyID), ShortStays: r.ShortStays != 0, Water: r.Water, Rent: r.Rent, Extra: r.Extra,
				Previous: r.PreviousReading, ReplacedUsage: r.ReplacedUsage,
			}
			if r.PresentReading.Valid {
				um.Present = &r.PresentReading.Float64
				if r.Water != waterOwn {
					um.Usage = round2(math.Max(0, r.PresentReading.Float64-r.PreviousReading) + r.ReplacedUsage)
				}
			}
			m.Usage += um.Usage
			m.Units = append(m.Units, um)
		}
		m.Usage = round2(m.Usage)
		var rate float64
		if m.Usage > 0 {
			rate = m.TotalBill / m.Usage
		}
		m.Rate = round2(rate)
		for j := range m.Units {
			b.charge(m, &m.Units[j], rate)
		}
	}
	return nil
}

// charge works out what the unit's tenant owes for the month.
func (b *book) charge(m *Month, um *UnitMonth, rate float64) {
	payments := b.monthPayments[[2]int64{m.ID, um.UnitID}]
	if um.TenancyID == nil {
		// Vacant: show what the tenant who left had paid. Short stays: all of it.
		for _, p := range payments {
			if p.Kind != kindDeposit && !(um.ShortStays && p.TenancyID != nil) {
				c := &um.RentCharge
				if p.Kind == kindWater {
					c = &um.WaterCharge
				}
				if um.ShortStays {
					c.Paid = round2(c.Paid + p.Amount)
				}
				c.PaidOn = p.PaidOn
			}
		}
		return
	}
	t := b.tenancyRows[*um.TenancyID]
	joined := t.StartPeriodID.Valid && t.StartPeriodID.Int64 == m.ID
	um.BilledUsage = um.Usage
	if joined {
		um.Before = t.StartUsage
		um.BilledUsage = round2(math.Max(0, um.Usage-t.StartUsage))
	}
	if um.Water == waterBilled {
		um.WaterCharge.Due = round2(um.BilledUsage * rate)
	}
	um.RentCharge.Due = um.Rent + um.Extra
	if joined && t.FirstRent.Valid {
		um.RentCharge.Due = t.FirstRent.Float64
	}
	for kind, c := range map[string]*Charge{kindWater: &um.WaterCharge, kindRent: &um.RentCharge} {
		for _, p := range payments {
			if p.Kind == kind && same(p.TenancyID, um.TenancyID) {
				c.Paid += p.Amount
				c.PaidOn = p.PaidOn
			}
		}
		c.Paid = round2(c.Paid)
		of := payer{*um.TenancyID, kind}
		c.Credit = b.ahead[of]
		c.Left = remaining(c.Due, c.Paid+c.Credit)
		if c.PaidOn == "" && c.Credit > 0 && c.Left == 0 {
			c.PaidOn = b.aheadOn[of]
		}
		// What's over counts toward the next month's, but not the rounding.
		b.ahead[of] = 0
		if over := round2(c.Paid + c.Credit - c.Due); over >= 1 {
			b.ahead[of], b.aheadOn[of] = over, c.PaidOn
		}
		// Once carried to the next month, what's left is the overdue item's.
		if m == b.latest() {
			continue
		}
		carried := false
		for _, o := range b.unitOverdue[um.UnitID] {
			if carriedFrom(o, m, um, kind) {
				if !carried {
					carried, c.Left = true, 0
				}
				c.Left = round2(c.Left + b.overdueLeft(o.ID))
				if on, ok := b.overduePaidOn[o.ID]; ok {
					c.PaidOn = on
				} else if o.Settled != 0 {
					c.UndatedID = &o.ID
				}
			}
		}
		if c.PaidOn != "" || c.Left > 0 {
			c.UndatedID = nil
		}
	}
}

// carriedFrom is whether the overdue item is what the unit's tenant left
// unpaid that month.
func carriedFrom(o ListOverdueItemsRow, m *Month, um *UnitMonth, kind string) bool {
	return o.UnitID == um.UnitID && o.Kind == kind && same(ptr(o.TenancyID), um.TenancyID) &&
		(o.Origin == originMonth && o.ChargePeriodID.Int64 == m.ID || o.PeriodLabel == m.name())
}

// remaining is what's left of due. People round what they pay, so less than a
// peso short is paid.
func remaining(due, paid float64) float64 {
	left := round2(math.Max(0, due-paid))
	if paid > 0 && left < 1 {
		return 0
	}
	return left
}

func (b *book) overdueLeft(id int64) float64 {
	o := b.overdueRows[id]
	if o.PaidAt.Valid {
		return 0
	}
	return remaining(o.Amount, b.paid[id])
}

func (b *book) tenancy(id int64) Tenancy {
	for _, t := range b.Tenancies {
		if t.ID == id {
			return t
		}
	}
	return Tenancy{}
}

// depositOpen is whether a deposit of any amount can be paid: none has been,
// and what's owed isn't known.
func (b *book) depositOpen(tenancyID int64) bool {
	return b.tenancyRows[tenancyID].DepositDue == 0 && b.deposits[tenancyID] == 0
}

// latest is the month being worked on, or nil before the first one.
func (b *book) latest() *Month {
	if len(b.Months) == 0 {
		return nil
	}
	return &b.Months[len(b.Months)-1]
}

// unitMonth is the unit in the latest month, or nil.
func (b *book) unitMonth(unitID int64) *UnitMonth {
	m := b.latest()
	if m == nil {
		return nil
	}
	for i := range m.Units {
		if m.Units[i].UnitID == unitID {
			return &m.Units[i]
		}
	}
	return nil
}

// name is how the month appears on overdue items, e.g. "Dec '26".
func (m *Month) name() string {
	if d, err := time.Parse(time.DateOnly, m.EndsOn); err == nil {
		return d.Format("Jan '06")
	}
	_, end, ok := strings.Cut(m.Label, " - ")
	if !ok {
		return m.Label
	}
	month, _, _ := strings.Cut(end, " ")
	return month
}

// placeStays counts each short stay's payment in the calendar month of its
// date, whichever period it was recorded in.
func (b *book) placeStays() {
	for i := range b.Payments {
		p := &b.Payments[i]
		from := [2]int64{p.MonthID, p.UnitID}
		if p.Kind != kindRent || p.TenancyID != nil || p.OverdueID != nil || b.monthRows[from].ShortStays == 0 {
			continue
		}
		month, ok := b.stayMonth(p.UnitID, p.PaidOn)
		if !ok || month == p.MonthID {
			continue
		}
		if _, exists := b.monthRows[[2]int64{month, p.UnitID}]; !exists {
			b.monthRows[[2]int64{month, p.UnitID}] = ListUnitMonthsRow{
				PeriodID: month, UnitID: p.UnitID, Water: b.unitRows[p.UnitID].Water, ShortStays: 1,
			}
		}
		b.monthPayments[from] = slices.DeleteFunc(b.monthPayments[from], func(x Payment) bool { return x.ID == p.ID })
		p.MonthID = month
		to := [2]int64{month, p.UnitID}
		b.monthPayments[to] = append(b.monthPayments[to], *p)
		slices.SortStableFunc(b.monthPayments[to], func(x, y Payment) int { return cmp.Compare(x.ID, y.ID) })
	}
}

// stayMonth is the month whose rent is for the calendar month of a date, if
// the unit was for short stays then or didn't have a row in that month yet.
func (b *book) stayMonth(unitID int64, paidOn string) (int64, bool) {
	removed := b.unitRows[unitID].RemovedPeriodID
	for _, m := range b.Months {
		if len(m.EndsOn) < 7 || !strings.HasPrefix(paidOn, m.EndsOn[:7]) {
			continue
		}
		if removed.Valid && m.ID >= removed.Int64 {
			continue
		}
		if row, ok := b.monthRows[[2]int64{m.ID, unitID}]; !ok || row.ShortStays != 0 {
			return m.ID, true
		}
	}
	return 0, false
}

// rentDueBy is the last day of the calendar month the rent is for. The dates
// and the cut-off are the water's: Nov 11 - Dec 10 has December's rent.
func (m *Month) rentDueBy() string {
	d, err := time.Parse(time.DateOnly, m.EndsOn)
	if err != nil {
		return m.CutOffOn
	}
	return time.Date(d.Year(), d.Month()+1, 0, 0, 0, 0, 0, time.UTC).Format(time.DateOnly)
}

func ptr(v sql.NullInt64) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func ptrFloat(v sql.NullFloat64) *float64 {
	if !v.Valid {
		return nil
	}
	return &v.Float64
}

func null(v *int64) sql.NullInt64 {
	if v == nil {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: *v, Valid: true}
}

func nullFloat(v *float64) sql.NullFloat64 {
	if v == nil {
		return sql.NullFloat64{}
	}
	return sql.NullFloat64{Float64: *v, Valid: true}
}

func same(a, b *int64) bool { return a == b || a != nil && b != nil && *a == *b }

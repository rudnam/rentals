// Package rentals keeps a landlord's book: units, tenants, monthly water
// bills split by in-house meter readings, rent, overdue balances and payments.
package rentals

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/httpx"
)

type Store struct {
	db *sql.DB
	q  *Queries
}

func NewStore(conn *sql.DB) *Store { return &Store{db: conn, q: New(conn)} }

func (s *Store) Book(ctx context.Context, userID int64) (Book, error) {
	var out Book
	err := s.inTx(ctx, func(q *Queries) error {
		b, err := loadBook(ctx, q, userID)
		if err == nil {
			out = b.Book
		}
		return err
	})
	return out, err
}

func (s *Store) inTx(ctx context.Context, fn func(q *Queries) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := fn(s.q.WithTx(tx)); err != nil {
		return err
	}
	return tx.Commit()
}

// change is one change to a user's book. Everything in book is the user's
// own, so an id that isn't in it is a 404.
type change struct {
	*Queries
	ctx  context.Context
	user int64
	book *book
	// paidWith is the first part of the payment being recorded.
	paidWith *int64
}

// Change makes one change in a transaction, saves what it changed and who made
// it (an email address) in the history, and returns the book after it.
func (s *Store) Change(ctx context.Context, userID int64, by string, fn func(c *change) error) (Book, error) {
	return s.ChangeIdempotent(ctx, userID, by, "", fn)
}

// ChangeIdempotent is Change with an optional Idempotency-Key: if the same user
// already committed this key, fn is skipped and the current book is returned.
func (s *Store) ChangeIdempotent(ctx context.Context, userID int64, by, key string, fn func(c *change) error) (Book, error) {
	var out Book
	err := s.inTx(ctx, func(q *Queries) error {
		if key != "" {
			n, err := q.ClaimIdempotencyKey(ctx, ClaimIdempotencyKeyParams{
				UserID:    userID,
				Key:       key,
				CreatedAt: db.Now().Format(time.RFC3339),
			})
			if err != nil {
				return err
			}
			if n == 0 {
				b, err := loadBook(ctx, q, userID)
				if err == nil {
					out = b.Book
				}
				return err
			}
		}
		b, err := loadBook(ctx, q, userID)
		if err != nil {
			return err
		}
		was := b.records() // a change may write to the book
		if err := fn(&change{Queries: q, ctx: ctx, user: userID, book: b}); err != nil {
			return err
		}
		after, err := loadBook(ctx, q, userID)
		if err != nil {
			return err
		}
		out = after.Book
		return q.log(ctx, userID, by, b, was, after)
	})
	return out, err
}

// reload reads the book again, with what the change has done so far.
func (c *change) reload() error {
	b, err := loadBook(c.ctx, c.Queries, c.user)
	if err == nil {
		c.book = b
	}
	return err
}

func bad(format string, args ...any) error {
	return httpx.Errorf(http.StatusBadRequest, format, args...)
}

func missing(what string) error { return httpx.Errorf(http.StatusNotFound, "%s not found", what) }

func peso(v float64) string {
	if v == math.Trunc(v) {
		return fmt.Sprintf("₱%.0f", v)
	}
	return fmt.Sprintf("₱%.2f", v)
}

// clean trims a name and checks its length.
func clean(what, s string, max int) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return "", bad("Enter the %s.", what)
	}
	return s, atMost(what, s, max)
}

func atMost(what, s string, max int) error {
	if len([]rune(s)) > max {
		return bad("The %s is too long.", what)
	}
	return nil
}

func isDate(what, s string) error {
	if _, err := time.Parse(time.DateOnly, s); err != nil {
		return bad("Choose the %s.", what)
	}
	return nil
}

func notNegative(values ...float64) error {
	for _, v := range values {
		if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) {
			return bad("Amounts and readings can't be negative.")
		}
	}
	return nil
}

func (c *change) latest() (*Month, error) {
	if m := c.book.latest(); m != nil {
		return m, nil
	}
	return nil, bad("Start your first month first.")
}

// unit finds a unit that is in the latest month.
func (c *change) unit(id int64) (*Month, *UnitMonth, error) {
	um := c.book.unitMonth(id)
	if um == nil {
		return nil, nil, missing("unit")
	}
	return c.book.latest(), um, nil
}

func (c *change) rowID(m *Month, unitID int64) int64 {
	return c.book.monthRows[[2]int64{m.ID, unitID}].ID
}

// ---------- settings ----------

type SettingsInput struct {
	WaterProvider string `json:"water_provider"`
}

func editSettings(c *change, _ int64, in SettingsInput) error {
	name, err := clean("name", in.WaterProvider, 30)
	if err != nil {
		return err
	}
	return c.SetWaterProvider(c.ctx, SetWaterProviderParams{UserID: c.user, WaterProvider: name})
}

type PropertyInput struct {
	Name string `json:"name"`
}

func (in PropertyInput) check(c *change, id int64) (string, error) {
	name, err := clean("name", in.Name, 40)
	if err != nil {
		return "", err
	}
	for _, p := range c.book.Properties {
		if p.ID != id && strings.EqualFold(p.Name, name) {
			return "", bad("Another property has this name.")
		}
	}
	return name, nil
}

func (c *change) property(id int64) bool {
	for _, p := range c.book.Properties {
		if p.ID == id {
			return true
		}
	}
	return false
}

func addProperty(c *change, _ int64, in PropertyInput) error {
	name, err := in.check(c, 0)
	if err != nil {
		return err
	}
	_, err = c.CreateProperty(c.ctx, CreatePropertyParams{UserID: c.user, Name: name, CreatedAt: db.Now()})
	return err
}

func editProperty(c *change, id int64, in PropertyInput) error {
	if !c.property(id) {
		return missing("property")
	}
	name, err := in.check(c, id)
	if err != nil {
		return err
	}
	return c.UpdateProperty(c.ctx, UpdatePropertyParams{ID: id, UserID: c.user, Name: name})
}

func removeProperty(c *change, id int64, _ none) error {
	if !c.property(id) {
		return missing("property")
	}
	n := 0
	for _, u := range c.book.unitRows {
		if u.PropertyID.Int64 == id && !u.RemovedPeriodID.Valid {
			n++
		}
	}
	if n > 0 {
		return bad("Move or remove its units first.")
	}
	return c.DeleteProperty(c.ctx, DeletePropertyParams{ID: id, UserID: c.user})
}

// ---------- units and tenants ----------

type UnitInput struct {
	Code       string  `json:"code"`
	PropertyID int64   `json:"property_id"`
	Section    string  `json:"section"`
	Water      string  `json:"water"`
	Rent       float64 `json:"rent"`
	Extra      float64 `json:"extra"`
	ExtraLabel string  `json:"extra_label"`
	Notes      string  `json:"notes"`
	MovedIn    string  `json:"moved_in"`
	Deposit    string  `json:"deposit"`
	// LeavingOn is the day the tenant plans to leave; empty for none, and
	// null keeps what it is.
	LeavingOn *string `json:"leaving_on"`
	// ShortStays keeps what the unit is when null.
	ShortStays *bool `json:"short_stays"`
	// Only when adding one:
	Vacant  bool    `json:"vacant"`
	Reading float64 `json:"reading"`
	// RentFrom is the month a new rent starts when editing one. When empty,
	// that's this month, or the next when this one's is paid.
	RentFrom string `json:"rent_from"`
}

const (
	rentThisMonth = "this_month"
	rentNextMonth = "next_month"
)

func (in *UnitInput) check(c *change, id int64) error {
	var err error
	if in.Code, err = clean("unit name", in.Code, 20); err != nil {
		return err
	}
	for _, u := range c.book.unitRows {
		if u.ID != id && !u.RemovedPeriodID.Valid && strings.EqualFold(u.Code, in.Code) {
			return bad("Another unit has this name.")
		}
	}
	if !c.property(in.PropertyID) {
		return bad("Choose a property.")
	}
	if in.Water != waterOwn && in.Water != waterBilled && in.Water != waterCommon {
		return bad("Choose how water is billed.")
	}
	in.Section, in.ExtraLabel, in.Notes = strings.TrimSpace(in.Section), strings.TrimSpace(in.ExtraLabel), strings.TrimSpace(in.Notes)
	in.MovedIn, in.Deposit = strings.TrimSpace(in.MovedIn), strings.TrimSpace(in.Deposit)
	for _, f := range []struct {
		what, s string
		max     int
	}{{"floor or section", in.Section, 24}, {"extra charge's name", in.ExtraLabel, 20}, {"note", in.Notes, 200}, {"move-in date", in.MovedIn, 30}, {"deposit", in.Deposit, 60}} {
		if err := atMost(f.what, f.s, f.max); err != nil {
			return err
		}
	}
	if in.ShortStays == nil {
		is := c.book.unitRows[id].ShortStays != 0
		in.ShortStays = &is
	}
	if *in.ShortStays { // nobody to bill for either
		in.Rent, in.Extra, in.ExtraLabel, in.Vacant = 0, 0, "", true
		if in.Water == waterBilled {
			in.Water = waterCommon
		}
	}
	return notNegative(in.Rent, in.Extra, in.Reading)
}

func addUnit(c *change, _ int64, in UnitInput) error {
	m, err := c.latest()
	if err != nil {
		return err
	}
	if err := in.check(c, 0); err != nil {
		return err
	}
	id, err := c.CreateUnit(c.ctx, CreateUnitParams{
		UserID: c.user, Code: in.Code, PropertyID: null(&in.PropertyID), Section: in.Section, Water: in.Water,
		BaseRent: in.Rent, ParkingFee: in.Extra, ExtraLabel: in.ExtraLabel, Notes: in.Notes, ShortStays: flag(*in.ShortStays),
		SortOrder: int64(len(c.book.Units) + 1), CreatedAt: db.Now(),
	})
	if err != nil {
		return err
	}
	var tenancy *int64
	if !in.Vacant {
		t, err := c.CreateTenancy(c.ctx, CreateTenancyParams{UserID: c.user, UnitID: id, MovedIn: in.MovedIn, Deposit: in.Deposit})
		if err != nil {
			return err
		}
		tenancy = &t
	}
	return c.CreateUnitMonth(c.ctx, CreateUnitMonthParams{
		UserID: c.user, PeriodID: m.ID, UnitID: id, TenancyID: null(tenancy), PreviousReading: in.Reading,
		Water: in.Water, Rent: in.Rent, Extra: in.Extra, ShortStays: flag(*in.ShortStays),
	})
}

func editUnit(c *change, id int64, in UnitInput) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
	if err := in.check(c, id); err != nil {
		return err
	}
	switch short := *in.ShortStays; {
	case short && um.TenancyID != nil:
		return bad("Move the tenant out first, then choose short stays.")
	case !short && um.ShortStays && um.RentCharge.Paid > 0:
		return bad("It has payments from short stays this month. Change it when the next month starts.")
	}
	if err := c.UpdateUnit(c.ctx, UpdateUnitParams{
		ID: id, UserID: c.user, Code: in.Code, PropertyID: null(&in.PropertyID), Section: in.Section, Water: in.Water,
		BaseRent: in.Rent, ParkingFee: in.Extra, ExtraLabel: in.ExtraLabel, Notes: in.Notes, ShortStays: flag(*in.ShortStays),
	}); err != nil {
		return err
	}
	if um.TenancyID != nil {
		t := c.book.tenancyRows[*um.TenancyID]
		if in.Deposit == c.book.tenancy(t.ID).Deposit { // left as shown, which can come from payments
			in.Deposit = t.Deposit
		}
		if t.DepositDue > 0 && in.Deposit != t.Deposit {
			t.DepositDue = depositAmount(in.Deposit)
		}
		if in.LeavingOn != nil {
			t.LeavingOn = strings.TrimSpace(*in.LeavingOn)
			if err := leavingOn(t.LeavingOn, in.MovedIn); err != nil {
				return err
			}
		}
		if err := c.UpdateTenancy(c.ctx, UpdateTenancyParams{ID: t.ID, UserID: c.user, MovedIn: in.MovedIn, LeavingOn: t.LeavingOn, Deposit: in.Deposit, DepositDue: t.DepositDue}); err != nil {
			return err
		}
	}
	// A month whose rent is paid keeps it, and the new one is for the next,
	// unless what they paid covers it: then it's more likely a correction.
	paid, rent := um.RentCharge, in.Rent+in.Extra
	covered := paid.Paid + paid.Credit
	settled := covered > 0 && paid.Left == 0 && (rent < paid.Due || remaining(rent, covered) > 0)
	if in.RentFrom == rentNextMonth || in.RentFrom != rentThisMonth && settled {
		in.Rent, in.Extra = um.Rent, um.Extra
	}
	return c.SetUnitMonthTerms(c.ctx, SetUnitMonthTermsParams{
		ID: c.rowID(m, id), UserID: c.user, TenancyID: null(um.TenancyID), Water: in.Water, Rent: in.Rent, Extra: in.Extra,
		ShortStays: flag(*in.ShortStays),
	})
}

// leavingOn checks a planned move-out date, which can be empty. The move-in
// date can be free text, which has no order.
func leavingOn(date, movedIn string) error {
	if date == "" {
		return nil
	}
	if err := isDate("move-out date", date); err != nil {
		return err
	}
	if isDate("", movedIn) == nil && date < movedIn {
		return bad("The move-out date can't be before the move-in date.")
	}
	return nil
}

func flag(on bool) int64 {
	if on {
		return 1
	}
	return 0
}

// removeUnit takes the unit out of this month and later ones.
func removeUnit(c *change, id int64, _ none) error {
	m, _, err := c.unit(id)
	if err != nil {
		return err
	}
	var owed float64
	for _, o := range c.book.Overdue {
		if o.UnitID == id {
			owed += o.Left
		}
	}
	if owed > 0 {
		return bad("It still has %s unpaid. Mark those paid or remove them first.", peso(round2(owed)))
	}
	for _, p := range c.book.Payments {
		if p.UnitID == id && p.MonthID == m.ID {
			return bad("It has a payment this month. Remove it when the next month starts.")
		}
	}
	return c.SetUnitRemoved(c.ctx, SetUnitRemovedParams{ID: id, UserID: c.user, RemovedPeriodID: null(&m.ID)})
}

// restoreUnit undoes removeUnit in the same month.
func restoreUnit(c *change, id int64, _ none) error {
	u, ok := c.book.unitRows[id]
	m := c.book.latest()
	if !ok || m == nil || !u.RemovedPeriodID.Valid || u.RemovedPeriodID.Int64 != m.ID {
		return missing("unit")
	}
	for _, other := range c.book.unitRows {
		if other.ID != id && !other.RemovedPeriodID.Valid && strings.EqualFold(other.Code, u.Code) {
			return bad("Another unit has this name.")
		}
	}
	return c.SetUnitRemoved(c.ctx, SetUnitRemovedParams{ID: id, UserID: c.user})
}

type MoveOutInput struct {
	Date string `json:"date"`
	// Reading is the meter's when they left; ignored without an in-house meter.
	Reading   float64 `json:"reading"`
	WaterOwed float64 `json:"water_owed"`
	RentOwed  float64 `json:"rent_owed"`
}

func moveOut(c *change, id int64, in MoveOutInput) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
	if um.TenancyID == nil {
		return bad("This unit is already vacant.")
	}
	if err := isDate("move-out date", in.Date); err != nil {
		return err
	}
	if err := notNegative(in.Reading, in.WaterOwed, in.RentOwed); err != nil {
		return err
	}
	var last *float64
	if um.Water != waterOwn {
		last = &in.Reading
		if in.Reading < um.Previous {
			return bad("The last reading can't be lower than %v.", um.Previous)
		}
		if um.Present != nil && *um.Present < in.Reading {
			if err := c.setReading(m, um, &in.Reading); err != nil {
				return err
			}
		}
	}
	// What they leave unpaid stays theirs, apart from the next tenant's.
	for _, o := range []struct {
		kind   string
		amount float64
	}{{kindRent, in.RentOwed}, {kindWater, in.WaterOwed}} {
		if o.amount == 0 {
			continue
		}
		if err := c.CreateOverdueItem(c.ctx, CreateOverdueItemParams{
			UserID: c.user, UnitID: id, TenancyID: null(um.TenancyID), Kind: o.kind, PeriodLabel: m.name(),
			Amount: round2(o.amount), ChargePeriodID: null(&m.ID), Origin: originMoveOut, CreatedAt: db.Now(),
		}); err != nil {
			return err
		}
	}
	if err := c.SetMovedOut(c.ctx, SetMovedOutParams{ID: *um.TenancyID, UserID: c.user, MovedOut: in.Date, EndPeriodID: null(&m.ID), EndReading: nullFloat(last)}); err != nil {
		return err
	}
	return c.setTenant(m, um, nil, um.Rent, um.Extra)
}

type MoveInInput struct {
	Date       string  `json:"date"`
	Reading    float64 `json:"reading"`
	Rent       float64 `json:"rent"`
	Extra      float64 `json:"extra"`
	ExtraLabel string  `json:"extra_label"`
	// FirstRent is this month's rent, when it isn't a full month's.
	FirstRent *float64 `json:"first_rent"`
	Deposit   string   `json:"deposit"`
	// DepositPaid is set by an import, whose deposits have all been received.
	DepositPaid bool `json:"-"`
}

func moveIn(c *change, id int64, in MoveInInput) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
	if um.TenancyID != nil {
		return bad("This unit already has a tenant.")
	}
	if um.ShortStays {
		return bad("This unit is for short stays. Change it to monthly first.")
	}
	if err := isDate("move-in date", in.Date); err != nil {
		return err
	}
	first := in.FirstRent
	if first == nil {
		first = new(float64)
		if m.EndsOn != "" && in.Date > m.EndsOn { // their rent starts with the next month
			in.FirstRent = first
		}
	}
	if err := notNegative(in.Reading, in.Rent, in.Extra, *first); err != nil {
		return err
	}
	in.ExtraLabel, in.Deposit = strings.TrimSpace(in.ExtraLabel), strings.TrimSpace(in.Deposit)
	if err := atMost("extra charge's name", in.ExtraLabel, 20); err != nil {
		return err
	}
	if err := atMost("deposit", in.Deposit, 60); err != nil {
		return err
	}
	var before float64 // used this month before they came
	if um.Water != waterOwn {
		least := um.Previous
		for _, t := range c.book.tenancyRows {
			if t.UnitID == id && t.EndPeriodID.Int64 == m.ID {
				least = max(least, t.EndReading.Float64)
			}
		}
		if in.Reading < least {
			return bad("The starting reading can't be lower than %v.", least)
		}
		before = in.Reading - um.Previous + um.ReplacedUsage
		if um.Present != nil && *um.Present < in.Reading {
			if err := c.setReading(m, um, &in.Reading); err != nil {
				return err
			}
		}
	}
	var due float64
	if !in.DepositPaid {
		due = depositAmount(in.Deposit)
	}
	t, err := c.CreateTenancy(c.ctx, CreateTenancyParams{
		UserID: c.user, UnitID: id, MovedIn: in.Date, Deposit: in.Deposit, DepositDue: due, StartPeriodID: null(&m.ID),
		StartUsage: before, FirstRent: nullFloat(in.FirstRent),
	})
	if err != nil {
		return err
	}
	if err := c.SetUnitRent(c.ctx, SetUnitRentParams{ID: id, UserID: c.user, BaseRent: in.Rent, ParkingFee: in.Extra, ExtraLabel: in.ExtraLabel}); err != nil {
		return err
	}
	return c.setTenant(m, um, &t, in.Rent, in.Extra)
}

// depositAmount reads "7,500" or "₱7,500"; other text is 0.
func depositAmount(text string) float64 {
	v, err := strconv.ParseFloat(strings.ReplaceAll(strings.TrimPrefix(text, "₱"), ",", ""), 64)
	if err != nil || !(v > 0) || math.IsInf(v, 0) {
		return 0
	}
	return round2(v)
}

// undoMove takes back the unit's last move of this month.
func undoMove(c *change, id int64, _ none) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
	if um.ShortStays {
		return bad("This unit is for short stays now, so the move can't be undone.")
	}
	if um.TenancyID != nil { // they moved in
		t := c.book.tenancyRows[*um.TenancyID]
		if !t.StartPeriodID.Valid || t.StartPeriodID.Int64 != m.ID {
			return bad("Nobody moved this month.")
		}
		for _, p := range c.book.Payments {
			if same(p.TenancyID, &t.ID) {
				return bad("They have already paid something. Move them out instead.")
			}
		}
		if err := c.setTenant(m, um, nil, um.Rent, um.Extra); err != nil {
			return err
		}
		return c.DeleteTenancy(c.ctx, DeleteTenancyParams{ID: t.ID, UserID: c.user})
	}
	var last *ListTenanciesRow
	for _, t := range c.book.tenancyRows {
		if t.UnitID == id && t.EndPeriodID.Valid && t.EndPeriodID.Int64 == m.ID && (last == nil || t.ID > last.ID) {
			last = &t
		}
	}
	if last == nil {
		return bad("Nobody moved this month.")
	}
	for _, o := range c.book.overdueRows {
		if o.Origin != originMoveOut || !same(ptr(o.TenancyID), &last.ID) {
			continue
		}
		if c.book.paid[o.ID] > 0 {
			return bad("Their last balance has a payment. Remove that first.")
		}
		if err := c.DeleteOverdueItem(c.ctx, DeleteOverdueItemParams{ID: o.ID, UserID: c.user}); err != nil {
			return err
		}
	}
	if err := c.SetMovedOut(c.ctx, SetMovedOutParams{ID: last.ID, UserID: c.user}); err != nil {
		return err
	}
	return c.setTenant(m, um, &last.ID, um.Rent, um.Extra)
}

func (c *change) setTenant(m *Month, um *UnitMonth, tenancy *int64, rent, extra float64) error {
	return c.SetUnitMonthTerms(c.ctx, SetUnitMonthTermsParams{
		ID: c.rowID(m, um.UnitID), UserID: c.user, TenancyID: null(tenancy), Water: um.Water, Rent: rent, Extra: extra, ShortStays: flag(um.ShortStays),
	})
}

func (c *change) setReading(m *Month, um *UnitMonth, present *float64) error {
	return c.SetReading(c.ctx, SetReadingParams{
		ID: c.rowID(m, um.UnitID), UserID: c.user, PreviousReading: um.Previous, PresentReading: nullFloat(present), ReplacedUsage: um.ReplacedUsage,
	})
}

type ReadingInput struct {
	Previous float64 `json:"previous"`
	// Present is null when it hasn't been read.
	Present       *float64 `json:"present"`
	ReplacedUsage float64  `json:"replaced_usage"`
	// MonthID is the latest month, when null, or the one before it.
	MonthID *int64 `json:"month_id"`
}

func enterReading(c *change, id int64, in ReadingInput) error {
	m, err := c.latest()
	if err == nil && in.MonthID != nil {
		m, err = c.checkWater(*in.MonthID)
	}
	if err != nil {
		return err
	}
	i := slices.IndexFunc(m.Units, func(um UnitMonth) bool { return um.UnitID == id })
	if i < 0 {
		return missing("unit")
	}
	um := &m.Units[i]
	if um.Water == waterOwn {
		return bad("This unit has no in-house meter.")
	}
	if err := notNegative(in.Previous, in.ReplacedUsage); err != nil {
		return err
	}
	if in.Present != nil {
		if err := notNegative(*in.Present); err != nil {
			return err
		}
	}
	before := c.book.short()
	if err := c.SetReading(c.ctx, SetReadingParams{
		ID: c.rowID(m, id), UserID: c.user, PreviousReading: in.Previous, PresentReading: nullFloat(in.Present), ReplacedUsage: in.ReplacedUsage,
	}); err != nil {
		return err
	}
	last := c.book.latest()
	if m == last {
		return nil
	}
	// The next month started from this reading, unless that was corrected.
	if next := c.book.unitMonth(id); next != nil && next.Previous == um.end() {
		um.Previous, um.Present = in.Previous, in.Present
		if err := c.SetReading(c.ctx, SetReadingParams{
			ID: c.rowID(last, id), UserID: c.user, PreviousReading: um.end(), PresentReading: nullFloat(next.Present), ReplacedUsage: next.ReplacedUsage,
		}); err != nil {
			return err
		}
	}
	return c.recarry(before)
}

// end is the reading the next month starts from.
func (um *UnitMonth) end() float64 {
	if um.Present != nil {
		return *um.Present
	}
	return um.Previous
}

// ---------- months ----------

type MonthInput struct {
	StartsOn string `json:"starts_on"`
	EndsOn   string `json:"ends_on"`
	CutOffOn string `json:"cut_off_on"`
}

func (in MonthInput) label() (string, error) {
	from, err1 := time.Parse(time.DateOnly, in.StartsOn)
	to, err2 := time.Parse(time.DateOnly, in.EndsOn)
	if err1 != nil || err2 != nil {
		return "", bad("Choose the month's dates.")
	}
	if !to.After(from) {
		return "", bad("The month must end after it starts.")
	}
	if err := isDate("cut-off date", in.CutOffOn); err != nil {
		return "", err
	}
	return from.Format("Jan 2") + " - " + to.Format("Jan 2"), nil
}

// startMonth opens the next month: present readings become previous ones, and
// what's unpaid is carried over, each not late until its last day (dueBy).
func startMonth(c *change, _ int64, in MonthInput) error {
	label, err := in.label()
	if err != nil {
		return err
	}
	last := c.book.latest()
	if last != nil && last.StartsOn != "" && in.StartsOn <= last.StartsOn {
		return bad("The new month must start after the last one.")
	}
	id, err := c.CreatePeriod(c.ctx, CreatePeriodParams{
		UserID: c.user, Label: label, StartsOn: in.StartsOn, EndsOn: in.EndsOn, CutOffDate: in.CutOffOn, CreatedAt: db.Now(),
	})
	if err != nil {
		return err
	}
	if last == nil {
		return c.CreateWaterBill(c.ctx, CreateWaterBillParams{UserID: c.user, PeriodID: id, Name: "Main"})
	}
	for _, b := range last.Bills {
		if err := c.CreateWaterBill(c.ctx, CreateWaterBillParams{UserID: c.user, PeriodID: id, Name: b.Name}); err != nil {
			return err
		}
	}
	for _, um := range last.Units {
		if err := c.carryOver(last, &um); err != nil {
			return err
		}
		u := c.book.unitRows[um.UnitID]
		if err := c.CreateUnitMonth(c.ctx, CreateUnitMonthParams{
			UserID: c.user, PeriodID: id, UnitID: um.UnitID, TenancyID: null(um.TenancyID), PreviousReading: um.end(),
			Water: u.Water, Rent: u.BaseRent, Extra: u.ParkingFee, ShortStays: u.ShortStays,
		}); err != nil {
			return err
		}
	}
	return nil
}

func (c *change) carryOver(m *Month, um *UnitMonth) error {
	for _, o := range []struct {
		kind string
		Charge
	}{{kindRent, um.RentCharge}, {kindWater, um.WaterCharge}} {
		if o.Left == 0 || c.alreadyOverdue(um, o.kind, m.name()) {
			continue
		}
		note := ""
		if o.Paid+o.Credit > 0 {
			note = "bal"
		}
		if err := c.CreateOverdueItem(c.ctx, CreateOverdueItemParams{
			UserID: c.user, UnitID: um.UnitID, TenancyID: null(um.TenancyID), Kind: o.kind, PeriodLabel: m.name(),
			Amount: o.Left, Note: note, ChargePeriodID: null(&m.ID), Origin: originMonth, CreatedAt: db.Now(),
		}); err != nil {
			return err
		}
	}
	return nil
}

// alreadyOverdue is whether the owner has added the month's item by hand.
func (c *change) alreadyOverdue(um *UnitMonth, kind, month string) bool {
	for _, o := range c.book.Overdue {
		if o.UnitID == um.UnitID && o.Kind == kind && o.Month == month && same(o.TenancyID, um.TenancyID) {
			return true
		}
	}
	return false
}

func (c *change) checkLatest(id int64) (*Month, error) {
	m := c.book.latest()
	if m != nil && m.ID == id {
		return m, nil
	}
	for _, m := range c.book.Months {
		if m.ID == id {
			return nil, bad("Only the latest month can be changed.")
		}
	}
	return nil, missing("month")
}

// checkWater is checkLatest for water, whose meters and bills can come in
// after the next month has started.
func (c *change) checkWater(id int64) (*Month, error) {
	if n := len(c.book.Months); n > 1 && c.book.Months[n-2].ID == id {
		return &c.book.Months[n-2], nil
	}
	return c.checkLatest(id)
}

func editMonth(c *change, id int64, in MonthInput) error {
	if _, err := c.checkLatest(id); err != nil {
		return err
	}
	label, err := in.label()
	if err != nil {
		return err
	}
	if n := len(c.book.Months); n > 1 {
		if before := c.book.Months[n-2].StartsOn; before != "" && in.StartsOn <= before {
			return bad("The month must start after the one before it.")
		}
	}
	return c.UpdatePeriod(c.ctx, UpdatePeriodParams{ID: id, UserID: c.user, Label: label, StartsOn: in.StartsOn, EndsOn: in.EndsOn, CutOffDate: in.CutOffOn})
}

// removeMonth undoes startMonth, while nothing has been paid or moved since.
func removeMonth(c *change, id int64, _ none) error {
	if _, err := c.checkLatest(id); err != nil {
		return err
	}
	n := len(c.book.Months)
	if n == 1 {
		return bad("Your first month can't be deleted.")
	}
	before := c.book.Months[n-2].ID
	if c.book.stored[id] { // they'd be deleted with it
		return bad("This month has payments, so it can't be deleted.")
	}
	for _, t := range c.book.tenancyRows {
		if t.StartPeriodID.Int64 == id || t.EndPeriodID.Int64 == id {
			return bad("Someone moved in or out this month, so it can't be deleted.")
		}
	}
	for unitID, u := range c.book.unitRows {
		if _, had := c.book.monthRows[[2]int64{before, unitID}]; !had || u.RemovedPeriodID.Int64 == id {
			return bad("A unit was added or removed this month, so it can't be deleted.")
		}
	}
	for _, o := range c.book.overdueRows {
		if o.Origin == originMonth && o.ChargePeriodID.Int64 == before {
			if err := c.DeleteOverdueItem(c.ctx, DeleteOverdueItemParams{ID: o.ID, UserID: c.user}); err != nil {
				return err
			}
		}
	}
	return c.DeletePeriod(c.ctx, DeletePeriodParams{ID: id, UserID: c.user})
}

func slipsPrinted(c *change, id int64, _ none) error {
	if _, err := c.checkWater(id); err != nil {
		return err
	}
	return c.SetSlipsPrinted(c.ctx, SetSlipsPrintedParams{ID: id, UserID: c.user})
}

// BillsInput is the month's whole list of main meters.
type BillsInput struct {
	Bills []WaterBill `json:"bills"`
}

func setBills(c *change, id int64, in BillsInput) error {
	if _, err := c.checkWater(id); err != nil {
		return err
	}
	if len(in.Bills) == 0 {
		return bad("Keep at least one main meter.")
	}
	if len(in.Bills) > 50 {
		return bad("That's too many main meters.")
	}
	before := c.book.short()
	if err := c.DeleteWaterBills(c.ctx, DeleteWaterBillsParams{PeriodID: id, UserID: c.user}); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, b := range in.Bills {
		name, err := clean("meter's name", b.Name, 20)
		if err != nil {
			return err
		}
		if key := strings.ToLower(name); seen[key] {
			return bad("Another meter has this name.")
		} else {
			seen[key] = true
		}
		if err := notNegative(b.Usage, b.Amount); err != nil {
			return err
		}
		if err := c.CreateWaterBill(c.ctx, CreateWaterBillParams{UserID: c.user, PeriodID: id, Name: name, Usage: b.Usage, Amount: b.Amount}); err != nil {
			return err
		}
	}
	return c.recarry(before)
}

// ---------- payments and overdue items ----------

// PaymentInput is money a tenant gave, for one thing or several.
type PaymentInput struct {
	UnitID int64 `json:"unit_id"`
	// OverdueID when it pays an overdue item; otherwise Kind says which of
	// this month's charges.
	OverdueID *int64 `json:"overdue_id"`
	Kind      string `json:"kind"`
	// Items in place of those two when it pays several, in the order the
	// amount goes to them.
	Items []PaymentItem `json:"items"`
	// Next starts that month, whose rent gets what the items don't take.
	Next   *MonthInput `json:"next"`
	Amount float64     `json:"amount"`
	PaidOn string      `json:"paid_on"`
	Note   string      `json:"note"`
	// Parts, in place of Amount, are each payment's of those received together,
	// to correct them, or to put them back after they were deleted.
	Parts []PaymentPart `json:"parts"`
}

// PaymentPart is one payment of those received together: ID when it's there,
// and otherwise all that it was.
type PaymentPart struct {
	ID        int64   `json:"id"`
	Amount    float64 `json:"amount"`
	MonthID   int64   `json:"month_id"`
	TenancyID *int64  `json:"tenancy_id"`
	PaymentItem
}

type PaymentItem struct {
	OverdueID *int64 `json:"overdue_id"`
	Kind      string `json:"kind"`
}

func (in *PaymentInput) check() error {
	if err := isDate("date paid", in.PaidOn); err != nil {
		return err
	}
	in.Note = strings.TrimSpace(in.Note)
	if err := atMost("note", in.Note, 100); err != nil {
		return err
	}
	amounts := []*float64{&in.Amount}
	if len(in.Parts) > 0 {
		amounts = nil
		for i := range in.Parts {
			amounts = append(amounts, &in.Parts[i].Amount)
		}
	}
	for _, v := range amounts {
		if !(*v > 0) || math.IsInf(*v, 0) {
			return bad("Enter the amount.")
		}
		*v = round2(*v)
	}
	return nil
}

// share is the part of a payment that one item gets.
type share struct {
	PaymentItem
	tenancy *int64
	amount  float64
}

func recordPayment(c *change, _ int64, in PaymentInput) error {
	c.paidWith = nil // an import records many
	if err := in.check(); err != nil {
		return err
	}
	if len(in.Parts) > 0 {
		return putBackPayment(c, in)
	}
	if in.OverdueID != nil {
		if o := c.book.overdueRows[*in.OverdueID]; o.Settled != 0 && c.book.paid[o.ID] == 0 {
			return datePayment(c, o, in)
		}
	}
	if um := c.book.unitMonth(in.UnitID); um != nil && um.ShortStays && in.OverdueID == nil &&
		!slices.ContainsFunc(in.Items, func(x PaymentItem) bool { return x.OverdueID != nil }) {
		month, err := c.stayMonth(in.UnitID, in.PaidOn)
		if err != nil {
			return err
		}
		return c.addPayment(in, month, share{PaymentItem{Kind: kindRent}, nil, in.Amount})
	}
	items := in.Items
	if len(items) == 0 && in.Next == nil {
		items = []PaymentItem{{in.OverdueID, in.Kind}}
	}
	rest := in.Amount
	last := []PaymentItem{{Kind: kindRent}}
	if um := c.book.unitMonth(in.UnitID); in.Next != nil && um != nil && um.TenancyID != nil && c.book.depositOpen(*um.TenancyID) {
		// A deposit of any amount gets what the next month's rent leaves.
		if i := slices.IndexFunc(items, isDeposit); i >= 0 {
			last = append(last, items[i])
			items = slices.Delete(slices.Clone(items), i, i+1)
		}
	}
	if len(items) > 0 {
		shares, over, err := c.split(in.UnitID, items, rest, in.Next != nil)
		if err != nil {
			return err
		}
		if err := c.pay(in, shares); err != nil {
			return err
		}
		rest = over
	}
	if in.Next == nil {
		return nil
	}
	if rest < 1 {
		return bad("That isn't enough to also pay the next month's rent.")
	}
	if err := c.reload(); err != nil { // so what's now paid isn't carried over
		return err
	}
	if err := startMonth(c, 0, *in.Next); err != nil {
		return err
	}
	if err := c.reload(); err != nil {
		return err
	}
	shares, _, err := c.split(in.UnitID, last, rest, false)
	if err != nil {
		return err
	}
	return c.pay(in, shares)
}

// datePayment records what the overdue item says was paid, now that it's known
// when. It was received in the month with that date.
func datePayment(c *change, o ListOverdueItemsRow, in PaymentInput) error {
	if o.UnitID != in.UnitID {
		return missing("overdue item")
	}
	if in.Amount >= o.Amount+1 {
		return bad("That month only owes %s.", peso(o.Amount))
	}
	month := c.book.Months[0].ID
	for _, m := range c.book.Months {
		if m.StartsOn <= in.PaidOn {
			month = m.ID
		}
	}
	return c.addPayment(in, month, share{PaymentItem{&o.ID, o.Kind}, ptr(o.TenancyID), in.Amount})
}

// putBackPayment undoes removePayment, also in an earlier month.
func putBackPayment(c *change, in PaymentInput) error {
	for _, part := range in.Parts {
		if _, ok := c.book.monthRows[[2]int64{part.MonthID, in.UnitID}]; !ok {
			return missing("month")
		}
		if part.TenancyID != nil {
			if t, ok := c.book.tenancyRows[*part.TenancyID]; !ok || t.UnitID != in.UnitID {
				return missing("tenant")
			}
		}
		if part.OverdueID != nil {
			if o, ok := c.book.overdueRows[*part.OverdueID]; !ok || o.UnitID != in.UnitID {
				return missing("overdue item")
			}
		}
		if part.Kind != kindWater && part.Kind != kindRent && part.Kind != kindDeposit {
			return bad("Choose what the payment is for.")
		}
		if err := c.addPayment(in, part.MonthID, share{part.PaymentItem, part.TenancyID, part.Amount}); err != nil {
			return err
		}
	}
	return c.recarry(c.book.short())
}

// stayMonth is the month a short stay's payment counts in: the calendar month
// of its date, as for all rent, or the latest when the unit wasn't for short stays then.
// If the unit wasn't in that month yet, a short-stays row is added for it.
func (c *change) stayMonth(unitID int64, paidOn string) (int64, error) {
	id, ok := c.book.stayMonth(unitID, paidOn)
	if !ok {
		return c.book.latest().ID, nil
	}
	key := [2]int64{id, unitID}
	if row, exists := c.book.monthRows[key]; !exists || row.ID == 0 {
		water := c.book.unitRows[unitID].Water
		if err := c.CreateUnitMonth(c.ctx, CreateUnitMonthParams{
			UserID: c.user, PeriodID: id, UnitID: unitID, Water: water, ShortStays: 1,
		}); err != nil {
			return 0, err
		}
		c.book.monthRows[key] = ListUnitMonthsRow{ID: 1, PeriodID: id, UnitID: unitID, Water: water, ShortStays: 1}
	}
	return id, nil
}

func isDeposit(x PaymentItem) bool { return x.OverdueID == nil && x.Kind == kindDeposit }

// split gives each item what it needs, in order, and a deposit of any amount
// what the others leave. What's over otherwise counts toward
// the tenant's next rent, or water when no rent is being paid, unless it's
// asked for back.
func (c *change) split(unitID int64, items []PaymentItem, amount float64, back bool) (shares []share, over float64, err error) {
	_, um, err := c.unit(unitID)
	if err != nil {
		return nil, 0, err
	}
	over = amount
	extra := ""
	open := um.TenancyID != nil && slices.ContainsFunc(items, isDeposit) && c.book.depositOpen(*um.TenancyID)
	if open {
		items = slices.Clone(items)
		slices.SortStableFunc(items, func(a, b PaymentItem) int {
			return int(flag(isDeposit(a)) - flag(isDeposit(b)))
		})
	}
	var owed float64
	for i, item := range items {
		if slices.ContainsFunc(items[:i], func(x PaymentItem) bool {
			return same(x.OverdueID, item.OverdueID) && (item.OverdueID != nil || x.Kind == item.Kind)
		}) {
			return nil, 0, bad("Choose each item once.")
		}
		tenancy, left := um.TenancyID, 0.0
		switch {
		case item.OverdueID != nil:
			o, ok := c.book.overdueRows[*item.OverdueID]
			if !ok || o.UnitID != unitID {
				return nil, 0, missing("overdue item")
			}
			item.Kind, tenancy, left = o.Kind, ptr(o.TenancyID), c.book.overdueLeft(o.ID)
		case item.Kind != kindWater && item.Kind != kindRent && item.Kind != kindDeposit:
			return nil, 0, bad("Choose what the payment is for.")
		case tenancy == nil:
			return nil, 0, bad("This unit is vacant.")
		case item.Kind == kindWater:
			left = um.WaterCharge.Left
		case item.Kind == kindRent:
			left = um.RentCharge.Left
		case open:
			if left = over; left == 0 {
				return nil, 0, bad("Nothing is left for the deposit.")
			}
		default:
			left = c.book.tenancy(*tenancy).DepositLeft
		}
		if um.TenancyID != nil && same(tenancy, um.TenancyID) && item.Kind != kindDeposit && extra != kindRent {
			extra = item.Kind
		}
		owed += left
		if got := round2(min(over, left)); got > 0 {
			shares = append(shares, share{item, tenancy, got})
			over = round2(over - got)
		}
	}
	switch {
	case over == 0 || back:
		return shares, over, nil
	case over < 1 && len(shares) > 0: // rounded up
		shares[len(shares)-1].amount = round2(shares[len(shares)-1].amount + over)
		return shares, 0, nil
	case extra == "":
		return nil, 0, bad("Only %s is owed.", peso(round2(owed)))
	}
	for i := range shares {
		if shares[i].OverdueID == nil && shares[i].Kind == extra {
			shares[i].amount = round2(shares[i].amount + over)
			return shares, 0, nil
		}
	}
	return append(shares, share{PaymentItem{Kind: extra}, um.TenancyID, over}), 0, nil
}

func (c *change) pay(in PaymentInput, shares []share) error {
	for _, s := range shares {
		if err := c.addPayment(in, c.book.latest().ID, s); err != nil {
			return err
		}
	}
	return nil
}

// addPayment records one part of what was received, together with those this
// change has already added.
func (c *change) addPayment(in PaymentInput, month int64, s share) error {
	id, err := c.CreatePayment(c.ctx, CreatePaymentParams{
		UserID: c.user, UnitID: in.UnitID, PeriodID: month, TenancyID: null(s.tenancy), OverdueID: null(s.OverdueID),
		Kind: s.Kind, Amount: s.amount, PaidOn: in.PaidOn, Note: in.Note, PaidWith: null(c.paidWith), CreatedAt: db.Now(),
	})
	if err != nil {
		return err
	}
	if c.paidWith == nil {
		c.paidWith = &id
	}
	if s.OverdueID == nil {
		return nil
	}
	return c.settle(*s.OverdueID, c.book.paid[*s.OverdueID]+s.amount)
}

// settle marks an overdue item paid once its payments cover it, or when it was
// paid without a record of it.
func (c *change) settle(id int64, paid float64) error {
	o := c.book.overdueRows[id]
	at := sql.NullTime{Time: db.Now(), Valid: o.Settled != 0 || remaining(o.Amount, paid) == 0}
	return c.SetOverduePaidAt(c.ctx, SetOverduePaidAtParams{ID: id, UserID: c.user, PaidAt: at})
}

// payment is the payment, with those received together with it.
func (c *change) payment(id int64) ([]Payment, error) {
	first := func(p Payment) int64 {
		if p.PaidWith != nil {
			return *p.PaidWith
		}
		return p.ID
	}
	for _, p := range c.book.Payments {
		if p.ID == id {
			return slices.DeleteFunc(slices.Clone(c.book.Payments), func(x Payment) bool { return first(x) != first(p) }), nil
		}
	}
	return nil, missing("payment")
}

func editPayment(c *change, id int64, in PaymentInput) error {
	list, err := c.payment(id)
	if err != nil {
		return err
	}
	if len(in.Parts) == 0 {
		in.Parts = []PaymentPart{{ID: id, Amount: in.Amount}}
	}
	if err := in.check(); err != nil {
		return err
	}
	amounts := map[int64]float64{}
	for _, part := range in.Parts {
		if !slices.ContainsFunc(list, func(p Payment) bool { return p.ID == part.ID }) {
			return missing("payment")
		}
		amounts[part.ID] = part.Amount
	}
	for _, p := range list {
		amount, ok := amounts[p.ID]
		if !ok {
			amount = p.Amount
		}
		if p.OverdueID != nil {
			others := c.book.paid[*p.OverdueID] - p.Amount
			if most := round2(c.book.overdueRows[*p.OverdueID].Amount - others); amount >= most+1 {
				return bad("That month only owes %s.", peso(most))
			}
			if err := c.settle(*p.OverdueID, others+amount); err != nil {
				return err
			}
		}
		month := p.MonthID
		if row := c.book.monthRows[[2]int64{month, p.UnitID}]; p.TenancyID == nil && p.OverdueID == nil && row.ShortStays != 0 && (in.PaidOn != p.PaidOn || row.ID == 0) {
			var err error
			month, err = c.stayMonth(p.UnitID, in.PaidOn)
			if err != nil {
				return err
			}
		}
		if err := c.UpdatePayment(c.ctx, UpdatePaymentParams{ID: p.ID, UserID: c.user, PeriodID: month, Amount: amount, PaidOn: in.PaidOn, Note: in.Note}); err != nil {
			return err
		}
	}
	return c.recarry(c.book.short())
}

func removePayment(c *change, id int64, _ none) error {
	list, err := c.payment(id)
	if err != nil {
		return err
	}
	for _, p := range list {
		if p.OverdueID != nil {
			if err := c.settle(*p.OverdueID, c.book.paid[*p.OverdueID]-p.Amount); err != nil {
				return err
			}
		}
		if err := c.DeletePayment(c.ctx, DeletePaymentParams{ID: p.ID, UserID: c.user}); err != nil {
			return err
		}
	}
	return c.recarry(c.book.short())
}

// owedFor is one tenant's rent or water for a month.
type owedFor struct {
	month, unit, tenancy int64
	kind                 string
}

// short is what each month's payments leave of its charges.
func (b *book) short() map[owedFor]float64 {
	out := map[owedFor]float64{}
	for _, m := range b.Months {
		for _, um := range m.Units {
			if um.TenancyID != nil {
				for kind, c := range map[string]Charge{kindRent: um.RentCharge, kindWater: um.WaterCharge} {
					out[owedFor{m.ID, um.UnitID, *um.TenancyID, kind}] = remaining(c.Due, c.Paid+c.Credit)
				}
			}
		}
	}
	return out
}

// recarry corrects what earlier months carried over, after a change to a
// payment, reading or bill of one of them. before is short() before it.
func (c *change) recarry(before map[owedFor]float64) error {
	if err := c.reload(); err != nil {
		return err
	}
	after := c.book.short()
	for i := range c.book.Months[:len(c.book.Months)-1] {
		m := &c.book.Months[i]
		for _, um := range m.Units {
			if um.TenancyID == nil {
				continue
			}
			for _, kind := range []string{kindRent, kindWater} {
				k := owedFor{m.ID, um.UnitID, *um.TenancyID, kind}
				if more := round2(after[k] - before[k]); more != 0 {
					if err := c.carryMore(m, &um, kind, more); err != nil {
						return err
					}
				}
			}
		}
	}
	return nil
}

// carryMore adds to what the month carried over, or takes from it.
func (c *change) carryMore(m *Month, um *UnitMonth, kind string, more float64) error {
	for _, o := range c.book.overdueRows {
		if !carriedFrom(o, m, um, kind) {
			continue
		}
		paid := c.book.paid[o.ID]
		if o.Amount = round2(max(o.Amount+more, paid)); o.Amount == 0 {
			return c.DeleteOverdueItem(c.ctx, DeleteOverdueItemParams{ID: o.ID, UserID: c.user})
		}
		o.Settled = 0
		c.book.overdueRows[o.ID] = o
		if err := c.UpdateOverdueItem(c.ctx, UpdateOverdueItemParams{
			ID: o.ID, UserID: c.user, Kind: o.Kind, PeriodLabel: o.PeriodLabel, Amount: o.Amount, Note: o.Note,
		}); err != nil {
			return err
		}
		return c.settle(o.ID, paid)
	}
	if more < 0 {
		return nil
	}
	return c.CreateOverdueItem(c.ctx, CreateOverdueItemParams{
		UserID: c.user, UnitID: um.UnitID, TenancyID: null(um.TenancyID), Kind: kind, PeriodLabel: m.name(),
		Amount: more, ChargePeriodID: null(&m.ID), Origin: originMonth, CreatedAt: db.Now(),
	})
}

type OverdueInput struct {
	UnitID int64  `json:"unit_id"`
	Kind   string `json:"kind"`
	Month  string `json:"month"`
	// Amount is what is still owed.
	Amount float64 `json:"amount"`
	Note   string  `json:"note"`
}

func (in *OverdueInput) check() error {
	var err error
	if in.Kind != kindWater && in.Kind != kindRent {
		return bad("Choose rent or water.")
	}
	if in.Month, err = clean("month", in.Month, 30); err != nil {
		return err
	}
	in.Note = strings.TrimSpace(in.Note)
	if err := atMost("note", in.Note, 60); err != nil {
		return err
	}
	if !(in.Amount > 0) || math.IsInf(in.Amount, 0) {
		return bad("Enter the amount.")
	}
	return nil
}

func addOverdue(c *change, _ int64, in OverdueInput) error {
	m, um, err := c.unit(in.UnitID)
	if err != nil {
		return err
	}
	if um.TenancyID == nil {
		return bad("This unit is vacant.")
	}
	if err := in.check(); err != nil {
		return err
	}
	if in.Month == m.name() {
		return bad("%s isn't over yet. What's unpaid moves here by itself when the next month starts.", in.Month)
	}
	return c.CreateOverdueItem(c.ctx, CreateOverdueItemParams{
		UserID: c.user, UnitID: in.UnitID, TenancyID: null(um.TenancyID), Kind: in.Kind, PeriodLabel: in.Month,
		Amount: round2(in.Amount), Note: in.Note, CreatedAt: db.Now(),
	})
}

func editOverdue(c *change, id int64, in OverdueInput) error {
	if _, ok := c.book.overdueRows[id]; !ok {
		return missing("overdue item")
	}
	if err := in.check(); err != nil {
		return err
	}
	return c.setOverdue(id, in, c.book.paid[id]+in.Amount)
}

// setOverdue changes the item, and whether it's paid.
func (c *change) setOverdue(id int64, in OverdueInput, amount float64) error {
	o := c.book.overdueRows[id]
	o.Amount, o.Settled = round2(amount), 0
	c.book.overdueRows[id] = o
	if err := c.UpdateOverdueItem(c.ctx, UpdateOverdueItemParams{
		ID: id, UserID: c.user, Kind: in.Kind, PeriodLabel: in.Month, Amount: o.Amount, Note: in.Note,
	}); err != nil {
		return err
	}
	return c.settle(id, c.book.paid[id])
}

// removeOverdue is for what won't be paid. A part that was stays as it is.
func removeOverdue(c *change, id int64, _ none) error {
	o, ok := c.book.overdueRows[id]
	if !ok {
		return missing("overdue item")
	}
	if paid := c.book.paid[id]; paid > 0 {
		return c.setOverdue(id, OverdueInput{Kind: o.Kind, Month: o.PeriodLabel, Note: o.Note}, paid)
	}
	return c.DeleteOverdueItem(c.ctx, DeleteOverdueItemParams{ID: id, UserID: c.user})
}

// Package rentals keeps a landlord's book: units, tenants, monthly water
// bills split by in-house meter readings, rent, overdue balances and payments.
package rentals

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"net/http"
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
}

// Change makes one change in a transaction and returns the book after it.
func (s *Store) Change(ctx context.Context, userID int64, fn func(c *change) error) (Book, error) {
	var out Book
	err := s.inTx(ctx, func(q *Queries) error {
		b, err := loadBook(ctx, q, userID)
		if err != nil {
			return err
		}
		if err := fn(&change{Queries: q, ctx: ctx, user: userID, book: b}); err != nil {
			return err
		}
		if b, err = loadBook(ctx, q, userID); err != nil {
			return err
		}
		out = b.Book
		return nil
	})
	return out, err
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
	// Only when adding one:
	Vacant  bool    `json:"vacant"`
	Reading float64 `json:"reading"`
}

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
		BaseRent: in.Rent, ParkingFee: in.Extra, ExtraLabel: in.ExtraLabel, Notes: in.Notes,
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
		Water: in.Water, Rent: in.Rent, Extra: in.Extra,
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
	if err := c.UpdateUnit(c.ctx, UpdateUnitParams{
		ID: id, UserID: c.user, Code: in.Code, PropertyID: null(&in.PropertyID), Section: in.Section, Water: in.Water,
		BaseRent: in.Rent, ParkingFee: in.Extra, ExtraLabel: in.ExtraLabel, Notes: in.Notes,
	}); err != nil {
		return err
	}
	if um.TenancyID != nil {
		if err := c.UpdateTenancy(c.ctx, UpdateTenancyParams{ID: *um.TenancyID, UserID: c.user, MovedIn: in.MovedIn, Deposit: in.Deposit}); err != nil {
			return err
		}
	}
	return c.SetUnitMonthTerms(c.ctx, SetUnitMonthTermsParams{
		ID: c.rowID(m, id), UserID: c.user, TenancyID: null(um.TenancyID), Water: in.Water, Rent: in.Rent, Extra: in.Extra,
	})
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
			return bad("It has a payment this month. Remove it after starting the next month.")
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
}

func moveIn(c *change, id int64, in MoveInInput) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
	if um.TenancyID != nil {
		return bad("This unit already has a tenant.")
	}
	if err := isDate("move-in date", in.Date); err != nil {
		return err
	}
	first := in.FirstRent
	if first == nil {
		first = new(float64)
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
	t, err := c.CreateTenancy(c.ctx, CreateTenancyParams{
		UserID: c.user, UnitID: id, MovedIn: in.Date, Deposit: in.Deposit, StartPeriodID: null(&m.ID),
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

// undoMove takes back the unit's last move of this month.
func undoMove(c *change, id int64, _ none) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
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
		ID: c.rowID(m, um.UnitID), UserID: c.user, TenancyID: null(tenancy), Water: um.Water, Rent: rent, Extra: extra,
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
}

func enterReading(c *change, id int64, in ReadingInput) error {
	m, um, err := c.unit(id)
	if err != nil {
		return err
	}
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
	return c.SetReading(c.ctx, SetReadingParams{
		ID: c.rowID(m, id), UserID: c.user, PreviousReading: in.Previous, PresentReading: nullFloat(in.Present), ReplacedUsage: in.ReplacedUsage,
	})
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
// what's unpaid is carried over: rent as overdue, water as due until the new
// month's cut-off (dueBy).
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
		previous := um.Previous
		if um.Present != nil {
			previous = *um.Present
		}
		u := c.book.unitRows[um.UnitID]
		if err := c.CreateUnitMonth(c.ctx, CreateUnitMonthParams{
			UserID: c.user, PeriodID: id, UnitID: um.UnitID, TenancyID: null(um.TenancyID), PreviousReading: previous,
			Water: u.Water, Rent: u.BaseRent, Extra: u.ParkingFee,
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
		if o.Paid > 0 {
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
	for _, p := range c.book.Payments {
		if p.MonthID == id {
			return bad("This month has payments, so it can't be deleted.")
		}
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
	if _, err := c.checkLatest(id); err != nil {
		return err
	}
	return c.SetSlipsPrinted(c.ctx, SetSlipsPrintedParams{ID: id, UserID: c.user})
}

// BillsInput is the month's whole list of main meters.
type BillsInput struct {
	Bills []WaterBill `json:"bills"`
}

func setBills(c *change, id int64, in BillsInput) error {
	if _, err := c.checkLatest(id); err != nil {
		return err
	}
	if len(in.Bills) == 0 {
		return bad("Keep at least one main meter.")
	}
	if len(in.Bills) > 50 {
		return bad("That's too many main meters.")
	}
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
	return nil
}

// ---------- payments and overdue items ----------

type PaymentInput struct {
	UnitID int64 `json:"unit_id"`
	// OverdueID when it pays an overdue item; otherwise Kind says which of
	// this month's charges.
	OverdueID *int64  `json:"overdue_id"`
	Kind      string  `json:"kind"`
	Amount    float64 `json:"amount"`
	PaidOn    string  `json:"paid_on"`
}

func (in PaymentInput) check() error {
	if err := isDate("date paid", in.PaidOn); err != nil {
		return err
	}
	if !(in.Amount > 0) || math.IsInf(in.Amount, 0) {
		return bad("Enter the amount.")
	}
	return nil
}

func recordPayment(c *change, _ int64, in PaymentInput) error {
	m, um, err := c.unit(in.UnitID)
	if err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	tenancy := um.TenancyID
	if in.OverdueID != nil {
		o, ok := c.book.overdueRows[*in.OverdueID]
		if !ok || o.UnitID != in.UnitID {
			return missing("overdue item")
		}
		if left := c.book.overdueLeft(o.ID); in.Amount > left {
			return bad("That month only owes %s.", peso(left))
		}
		in.Kind, tenancy = o.Kind, ptr(o.TenancyID)
	} else if in.Kind != kindWater && in.Kind != kindRent {
		return bad("Choose what the payment is for.")
	} else if tenancy == nil {
		return bad("This unit is vacant.")
	}
	if err := c.CreatePayment(c.ctx, CreatePaymentParams{
		UserID: c.user, UnitID: in.UnitID, PeriodID: m.ID, TenancyID: null(tenancy), OverdueID: null(in.OverdueID),
		Kind: in.Kind, Amount: round2(in.Amount), PaidOn: in.PaidOn, CreatedAt: db.Now(),
	}); err != nil {
		return err
	}
	if in.OverdueID != nil {
		return c.settle(*in.OverdueID, c.book.paid[*in.OverdueID]+in.Amount)
	}
	return nil
}

// settle marks an overdue item paid once its payments cover it.
func (c *change) settle(id int64, paid float64) error {
	at := sql.NullTime{Time: db.Now(), Valid: round2(paid) >= round2(c.book.overdueRows[id].Amount)}
	return c.SetOverduePaidAt(c.ctx, SetOverduePaidAtParams{ID: id, UserID: c.user, PaidAt: at})
}

// payment finds one that can still change: this month's, or an overdue item's.
func (c *change) payment(id int64) (Payment, error) {
	for _, p := range c.book.Payments {
		if p.ID == id {
			if p.OverdueID == nil && p.MonthID != c.book.latest().ID {
				return p, bad("That month is closed. Change its overdue item instead.")
			}
			return p, nil
		}
	}
	return Payment{}, missing("payment")
}

func editPayment(c *change, id int64, in PaymentInput) error {
	p, err := c.payment(id)
	if err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	if p.OverdueID != nil {
		others := c.book.paid[*p.OverdueID] - p.Amount
		if most := round2(c.book.overdueRows[*p.OverdueID].Amount - others); in.Amount > most {
			return bad("That month only owes %s.", peso(most))
		}
		if err := c.settle(*p.OverdueID, others+in.Amount); err != nil {
			return err
		}
	}
	return c.UpdatePayment(c.ctx, UpdatePaymentParams{ID: id, UserID: c.user, Amount: round2(in.Amount), PaidOn: in.PaidOn})
}

func removePayment(c *change, id int64, _ none) error {
	p, err := c.payment(id)
	if err != nil {
		return err
	}
	if p.OverdueID != nil {
		if err := c.settle(*p.OverdueID, c.book.paid[*p.OverdueID]-p.Amount); err != nil {
			return err
		}
	}
	return c.DeletePayment(c.ctx, DeletePaymentParams{ID: id, UserID: c.user})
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
		return bad("%s isn't over yet. What's unpaid moves here by itself when you start the next month.", in.Month)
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
	return c.UpdateOverdueItem(c.ctx, UpdateOverdueItemParams{
		ID: id, UserID: c.user, Kind: in.Kind, PeriodLabel: in.Month, Amount: round2(in.Amount + c.book.paid[id]), Note: in.Note,
	})
}

func removeOverdue(c *change, id int64, _ none) error {
	if _, ok := c.book.overdueRows[id]; !ok {
		return missing("overdue item")
	}
	if c.book.paid[id] > 0 {
		return bad("Part of it is paid, so it can't be removed.")
	}
	return c.DeleteOverdueItem(c.ctx, DeleteOverdueItemParams{ID: id, UserID: c.user})
}

package rentals

import (
	"context"
	"encoding/json"
	"maps"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/rudnam/rentals/internal/db"
)

// The history of changes: the book before an edit is compared with the book
// after it, so no edit can be left out, and what differs is saved with it.

// changesPage is how many entries one request gets.
const changesPage = 100

// record is one thing in the book, as text to compare.
type record struct {
	key           string
	what, name    string
	unit, tenancy int64
	month         int64 // set for what comes and goes with its month
	origin        string
	fields        []ChangeField // each value in To
}

func (r *record) add(field, value string) {
	r.fields = append(r.fields, ChangeField{Field: field, To: value})
}

func number(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }

func yes(on bool) string {
	if on {
		return "yes"
	}
	return ""
}

// records lists the book, with what an edit is mostly about last.
func (b *book) records() []record {
	var out []record
	add := func(r record, id int64, fields ...string) {
		r.key = r.what + " " + strconv.FormatInt(id, 10) + " " + strconv.FormatInt(r.month, 10)
		if r.what == "bill" {
			r.key += " " + strings.ToLower(r.name)
		}
		for i := 0; i < len(fields); i += 2 {
			r.add(fields[i], fields[i+1])
		}
		out = append(out, r)
	}
	add(record{what: "provider"}, 0, "name", b.WaterProvider)
	for _, p := range b.Properties {
		add(record{what: "property", name: p.Name}, p.ID, "name", p.Name)
	}
	for _, u := range b.Units {
		if b.unitRows[u.ID].RemovedPeriodID.Valid {
			continue
		}
		add(record{what: "unit", unit: u.ID}, u.ID,
			"code", u.Code, "property", strconv.FormatInt(u.PropertyID, 10), "section", u.Section, "water", u.Water,
			"rent", number(u.Rent), "extra", number(u.Extra), "extra_label", u.ExtraLabel, "note", u.Notes, "short_stays", yes(u.ShortStays))
	}
	for _, t := range b.Tenancies {
		last := ""
		if t.LastReading != nil {
			last = number(*t.LastReading)
		}
		add(record{what: "tenant", unit: t.UnitID, tenancy: t.ID}, t.ID,
			"moved_in", t.MovedIn, "leaving_on", t.LeavingOn, "moved_out", t.MovedOut, "deposit", b.tenancyRows[t.ID].Deposit, "last_reading", last)
	}
	ends := map[int64]float64{} // each unit's last reading so far
	for i := range b.Months {
		m := &b.Months[i]
		add(record{what: "month", name: m.Label}, m.ID,
			"starts_on", m.StartsOn, "ends_on", m.EndsOn, "cut_off_on", m.CutOffOn, "slips_printed", yes(m.SlipsPrinted))
		for _, w := range m.Bills {
			add(record{what: "bill", name: w.Name, month: m.ID}, 0, "amount", number(w.Amount), "usage", number(w.Usage))
		}
		for j := range m.Units {
			um := &m.Units[j]
			if um.Water == waterOwn {
				continue
			}
			r := record{what: "reading", name: m.Name, unit: um.UnitID, month: m.ID}
			present, previous := "", number(um.Previous)
			if um.Present != nil {
				present = number(*um.Present)
			}
			// It follows the month before, unless it was typed over.
			if end, ok := ends[um.UnitID]; ok && end == um.Previous {
				previous = ""
			}
			ends[um.UnitID] = um.end()
			add(r, um.UnitID, "present", present, "previous", previous, "replaced_usage", number(um.ReplacedUsage))
		}
	}
	for _, id := range slices.Sorted(maps.Keys(b.overdueRows)) {
		o := b.overdueRows[id]
		add(record{what: "debt", name: o.Kind, unit: o.UnitID, tenancy: o.TenancyID.Int64, origin: o.Origin}, o.ID,
			"kind", o.Kind, "month", o.PeriodLabel, "amount", number(o.Amount), "note", o.Note)
	}
	months := map[int64]string{}
	for _, m := range b.Months {
		months[m.ID] = m.Name
	}
	for _, p := range b.Payments {
		month := p.OverdueMonth
		if p.OverdueID == nil && p.Kind != kindDeposit {
			month = months[p.MonthID]
		}
		add(record{what: "payment", name: p.Kind, unit: p.UnitID}, p.ID,
			"month", month, "amount", number(p.Amount), "paid_on", p.PaidOn, "note", p.Note)
	}
	for _, m := range b.Money {
		add(record{what: "money", name: m.Name}, m.ID,
			"money_kind", m.Kind, "name", m.Name, "amount", number(m.Amount), "on", m.On, "monthly", yes(m.Monthly), "last_month", m.LastMonth, "note", m.Note)
	}
	return out
}

// entry is a Change being worked out.
type entry struct {
	record
	action string
}

// compare finds what an edit changed, leaving out what only follows from it:
// a new month's readings and bills, and what is carried over.
func compare(before, after []record) []entry {
	was, is := map[string]record{}, map[string]record{}
	for _, r := range before {
		was[r.key] = r
	}
	for _, r := range after {
		is[r.key] = r
	}
	both := func(month int64) bool {
		key := "month " + strconv.FormatInt(month, 10) + " 0"
		_, a := was[key]
		_, b := is[key]
		return a && b
	}
	comesWithMonth := func(r record) bool { return r.what == "reading" || r.month != 0 && !both(r.month) }

	var out []entry
	for _, r := range before {
		if _, ok := is[r.key]; ok || comesWithMonth(r) {
			continue
		}
		fields := slices.Clone(r.fields)
		for i := range fields {
			fields[i].From, fields[i].To = fields[i].To, ""
		}
		r.fields = fields
		out = append(out, entry{r, "removed"})
	}
	for _, r := range after {
		old, ok := was[r.key]
		if !ok {
			if !comesWithMonth(r) {
				out = append(out, entry{r, "added"})
			}
			continue
		}
		var fields []ChangeField
		for i, f := range r.fields {
			// Slips go back to not printed by themselves when a bill changes.
			if from := old.fields[i].To; from != f.To && !(f.Field == "slips_printed" && f.To == "") {
				fields = append(fields, ChangeField{Field: f.Field, From: from, To: f.To})
			}
		}
		if len(fields) > 0 {
			r.fields = fields
			out = append(out, entry{r, "changed"})
		}
	}

	find := func(what, action string, match func(e entry) bool) int {
		return slices.IndexFunc(out, func(e entry) bool { return e.what == what && (action == "" || e.action == action) && match(e) })
	}
	onlyDebts := !slices.ContainsFunc(out, func(e entry) bool { return e.what != "debt" })
	var kept []entry
	for i := range out {
		e := out[i]
		switch {
		case e.what == "debt" && e.origin == originMonth && !onlyDebts:
			continue
		case e.what == "debt" && e.origin == originMoveOut && e.action != "changed":
			// What someone leaves owing is part of moving out.
			if j := find("tenant", "changed", func(t entry) bool { return t.tenancy == e.tenancy }); j >= 0 {
				continue
			}
		case e.what == "tenant" && e.action == "added":
			if find("unit", "added", func(u entry) bool { return u.unit == e.unit }) >= 0 {
				continue
			}
		case e.what == "tenant" && e.action == "changed":
			for _, d := range out {
				if d.what == "debt" && d.origin == originMoveOut && d.action == "added" && d.tenancy == e.tenancy {
					for _, f := range d.fields {
						if f.Field == "amount" {
							e.fields = append(e.fields, ChangeField{Field: d.name + "_owed", To: f.To})
						}
					}
				}
			}
		}
		kept = append(kept, e)
	}
	return kept
}

// log saves what changed between two states of the book.
func (q *Queries) log(ctx context.Context, userID int64, by string, before *book, was []record, after *book) error {
	now := db.Now()
	name := func(id string) string { // a property's, as text
		for _, b := range []*book{after, before} {
			for _, p := range b.Properties {
				if strconv.FormatInt(p.ID, 10) == id {
					return p.Name
				}
			}
		}
		return ""
	}
	for _, e := range compare(was, after.records()) {
		row, ok := after.unitRows[e.unit]
		if !ok {
			row = before.unitRows[e.unit]
		}
		if _, was := before.unitRows[e.unit]; was && e.what == "unit" && e.action == "added" {
			e.action = "restored"
		}
		fields := []ChangeField{}
		for _, f := range e.fields {
			if f.Field == "property" {
				f.From, f.To = name(f.From), name(f.To)
			}
			if f.From != f.To {
				fields = append(fields, f)
			}
		}
		if err := q.logOne(ctx, CreateChangeParams{
			UserID: userID, MadeAt: now, MadeBy: by, What: e.what, Action: e.action, Unit: row.Code, Name: e.name,
		}, fields); err != nil {
			return err
		}
	}
	return nil
}

func (q *Queries) logOne(ctx context.Context, p CreateChangeParams, fields []ChangeField) error {
	text, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	p.Fields = string(text)
	return q.CreateChange(ctx, p)
}

// Changes lists what was changed, the latest first: before an entry's ID when
// it isn't 0, and only for units whose name has the text.
func (s *Store) Changes(ctx context.Context, userID, before int64, unit string) (Changes, error) {
	if before <= 0 {
		before = math.MaxInt64
	}
	rows, err := s.q.ListChanges(ctx, ListChangesParams{
		UserID: userID, Before: before, Unit: "%" + strings.ToLower(strings.TrimSpace(unit)) + "%", Most: changesPage + 1,
	})
	if err != nil {
		return Changes{}, err
	}
	out := Changes{Changes: []Change{}, More: len(rows) > changesPage}
	for _, r := range rows[:min(len(rows), changesPage)] {
		c := Change{ID: r.ID, At: r.MadeAt, By: r.MadeBy, What: r.What, Action: r.Action, Unit: r.Unit, Name: r.Name}
		if err := json.Unmarshal([]byte(r.Fields), &c.Fields); err != nil {
			return Changes{}, err
		}
		out.Changes = append(out.Changes, c)
	}
	return out, nil
}

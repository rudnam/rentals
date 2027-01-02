package rentals

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/xlsx"
)

// This file writes the book as the water computation spreadsheet the app
// replaces, laid out as sheet.go reads it: a sheet for each month, oldest
// first, then the slips on "Detail". The formulas work, so it can be carried on
// by hand, and it can be imported again. "Payments" lists every payment, since
// a month's sheet has room for only one of each kind.

// exportSheet answers with the book as a spreadsheet, for Google Sheets or Excel.
func (h *Handler) exportSheet(w http.ResponseWriter, r *http.Request) error {
	b, err := h.store.Book(r.Context(), account.UserFrom(r).ID)
	if err != nil {
		return err
	}
	data, err := WriteSpreadsheet(b)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="rentals-`+db.Now().Format(time.DateOnly)+`.xlsx"`)
	_, _ = w.Write(data) // when this fails, the client has left
	return nil
}

var (
	cellBox    = xlsx.Style{Border: true}
	cellMoney  = xlsx.Style{Border: true, Format: "#,##0.00"}
	cellHead   = xlsx.Style{Border: true, Bold: true, Wrap: true, Center: true}
	cellDay    = xlsx.Style{Border: true, Format: "mmm. d"}
	cellDate   = xlsx.Style{Border: true, Format: "mmm d, yyyy"}
	cellNote   = xlsx.Style{Border: true, Wrap: true}
	cellUnpaid = xlsx.Style{Border: true, Wrap: true, Red: true}
	cellTotal  = xlsx.Style{Border: true, Bold: true, Format: "#,##0.00"}
)

// WriteSpreadsheet makes the workbook, which opens on the latest month.
func WriteSpreadsheet(b Book) ([]byte, error) {
	e := exporter{b: b, units: map[int64]Unit{}, tenancies: map[int64]Tenancy{}, at: map[int64]int{}}
	for _, u := range b.Units {
		e.units[u.ID] = u
	}
	for _, t := range b.Tenancies {
		e.tenancies[t.ID] = t
	}
	e.prefix = e.slipPrefix()
	var pages []xlsx.Page
	slips := len(b.Months) - 1 // the last month that is billed
	for i, m := range b.Months {
		pages = append(pages, e.month(m))
		if m.Rate > 0 {
			slips = i
		}
	}
	active := max(0, len(pages)-1)
	if len(b.Months) > 0 {
		pages = append(pages, e.detail(b.Months[slips]))
	}
	pages = append(pages, e.payments())
	if len(b.Money) > 0 {
		pages = append(pages, e.money())
	}
	return xlsx.Write(pages, active)
}

type exporter struct {
	b         Book
	units     map[int64]Unit
	tenancies map[int64]Tenancy
	prefix    string        // what the slips put before "1A"
	at        map[int64]int // each unit's row on the sheet written last
}

// slipPrefix is what every billed unit's name starts with, such as "BA-". The
// monthly sheets leave it out.
func (e *exporter) slipPrefix() string {
	prefix := ""
	for _, u := range e.b.Units {
		if u.Water != waterBilled {
			continue
		}
		m := slipName.FindStringSubmatch(u.Code)
		if m == nil || (prefix != "" && m[1] != prefix) {
			return ""
		}
		prefix = m[1]
	}
	return prefix
}

// rate is what a cu.m costs, not rounded as in Month.
func rate(m Month) float64 {
	if m.Usage <= 0 {
		return 0
	}
	return m.TotalBill / m.Usage
}

// tab is a month's sheet name, such as "Nov11Dec10_26".
func tab(m Month) string {
	from, err1 := time.Parse(time.DateOnly, m.StartsOn)
	to, err2 := time.Parse(time.DateOnly, m.EndsOn)
	if err1 != nil || err2 != nil {
		return m.Name
	}
	return from.Format("Jan2") + to.Format("Jan2") + "_" + to.Format("06")
}

func (e *exporter) month(m Month) xlsx.Page {
	p := xlsx.Page{Name: tab(m), Freeze: 2, Widths: map[string]float64{
		"A": 16, "B": 10, "C": 10, "D": 13, "E": 11, "F": 46, "G": 32, "H": 9, "I": 11, "J": 5, "K": 13,
		// Unused in the original too: its later columns keep their letters.
		"L": 0, "M": 0, "N": 0, "O": 0, "P": 0, "Q": 0, "R": 0, "S": 0, "T": 0,
		"U": 11, "V": 13, "W": 16,
	}}
	var metered, rentOnly []UnitMonth
	for _, um := range m.Units {
		if um.Water == waterOwn {
			rentOnly = append(rentOnly, um)
		} else {
			metered = append(metered, um)
		}
	}
	total := len(metered) + 3
	firstBill := total + 3
	billTotal := firstBill + len(m.Bills)

	title := "Water computation"
	if len(metered) > 0 {
		if name := e.property(e.units[metered[0].UnitID]); name != "" {
			title = name + " " + title
		}
	}
	p.Set("A", 1, title, xlsx.Style{Bold: true})
	p.Set("C", 1, "Period:", xlsx.Style{})
	p.Set("D", 1, m.Label, xlsx.Style{})
	p.Set("F", 1, xlsx.Formula{Text: fmt.Sprintf(`IFERROR(E%d/D%d,0)`, billTotal, total), Value: rate(m)}, xlsx.Style{Format: "0.00", Center: true})
	p.Set("G", 1, "Cut-Off Date", xlsx.Style{})
	p.Set("H", 1, dateCell(m.CutOffOn), xlsx.Style{Format: "mmm. d"})
	for col, name := range map[string]string{
		"A": "Unit #", "B": "Present Mtr Rdg (m^3)", "C": "Previous Mtr Rdg (m^3)", "D": "Net Consumption (m^3)", "E": "Amount To Pay", "F": "Remarks",
		"G": "Rent O/Due", "H": "Rent Date", "I": "Rent", "J": "", "K": "Water Date", "U": "Water", "V": "Move-in Date", "W": "Deposit",
	} {
		p.Set(col, 2, name, cellHead)
	}

	e.at = map[int64]int{}
	n := 3
	for _, um := range metered {
		e.at[um.UnitID] = n
		e.meter(&p, n, m, um)
		n++
	}
	p.Set("A", total, "Total", cellTotal)
	p.Set("D", total, sumOf("D", 3, total-1, m.Usage), xlsx.Style{Border: true, Bold: true})
	p.Set("E", total, sumOf("E", 3, total-1, m.Usage*rate(m)), cellTotal)

	p.Set("A", firstBill-1, e.b.WaterProvider+" Bill", cellHead)
	p.Set("C", firstBill-1, "m^3", cellHead)
	p.Set("E", firstBill-1, "Amount", cellHead)
	var usage float64
	for i, w := range m.Bills {
		p.Set("A", firstBill+i, w.Name, cellBox)
		p.Set("C", firstBill+i, w.Usage, cellBox)
		p.Set("E", firstBill+i, w.Amount, cellMoney)
		usage += w.Usage
	}
	p.Set("A", billTotal, "Total", cellTotal)
	p.Set("C", billTotal, sumOf("C", firstBill, billTotal-1, usage), xlsx.Style{Border: true, Bold: true})
	p.Set("E", billTotal, sumOf("E", firstBill, billTotal-1, m.TotalBill), cellTotal)

	n = billTotal + 1
	if len(rentOnly) > 0 {
		for col, name := range map[string]string{"G": "Rent O/Due", "H": "Rent Date", "I": "Rent", "K": "Move-in Date", "U": "Deposit"} {
			p.Set(col, n, name, cellHead)
		}
		n++
	}
	for _, um := range rentOnly {
		p.Set("A", n, e.label(um), cellBox)
		if um.ShortStays {
			e.stays(&p, n, m, um)
			n++
			continue
		}
		e.rent(&p, n, m, um)
		since, deposit := e.tenant(um)
		p.Set("K", n, since, cellDate)
		p.Set("U", n, deposit, cellNote)
		n++
	}
	var rents float64
	for _, pay := range e.b.Payments {
		if pay.MonthID == m.ID && pay.Kind == kindRent && pay.OverdueID == nil {
			rents += pay.Amount
		}
	}
	p.Set("G", n, "Total rent", cellTotal)
	p.Set("I", n, sumOf("I", 3, n-1, rents), cellTotal)
	return p
}

// stays is the line of a unit for short stays: their sum, and each amount
// received from K on, past the columns that are hidden.
func (e *exporter) stays(p *xlsx.Page, n int, m Month, um UnitMonth) {
	p.Set("G", n, "Short stays", cellNote)
	p.Set("H", n, nil, cellBox)
	col := 11
	for _, pay := range e.b.Payments {
		if pay.UnitID == um.UnitID && pay.MonthID == m.ID && pay.Kind == kindRent && pay.OverdueID == nil && pay.TenancyID == nil {
			p.Set(xlsx.Column(col), n, pay.Amount, cellMoney)
			if col++; col == 12 {
				col = 21
			}
		}
	}
	p.Set("I", n, xlsx.Formula{Text: fmt.Sprintf("SUM(K%d:%s%d)", n, xlsx.Column(max(31, col)), n), Value: um.RentCharge.Paid}, cellMoney)
}

// meter is the line of a unit with an in-house meter.
func (e *exporter) meter(p *xlsx.Page, n int, m Month, um UnitMonth) {
	row := strconv.Itoa(n)
	p.Set("A", n, e.label(um), cellBox)
	p.Set("C", n, um.Previous, cellBox)
	amount := round2(um.Usage * rate(m))
	switch {
	case um.Present == nil: // works itself out once the reading is typed in
		p.Set("B", n, nil, cellBox)
		p.Set("D", n, xlsx.Formula{Text: `IF(B` + row + `="","",B` + row + `-C` + row + `)`, Value: ""}, cellBox)
		p.Set("E", n, xlsx.Formula{Text: `IF(D` + row + `="","",D` + row + `*$F$1)`, Value: ""}, cellMoney)
	default:
		p.Set("B", n, *um.Present, cellBox)
		if round2(*um.Present-um.Previous) == um.Usage {
			p.Set("D", n, xlsx.Formula{Text: "B" + row + "-C" + row, Value: um.Usage}, cellBox)
		} else { // the meter was replaced, or the reading is lower
			p.Set("D", n, um.Usage, cellBox)
		}
		charge := "D" + row
		if um.Water == waterBilled && um.TenancyID != nil {
			amount = um.WaterCharge.Due
			if um.BilledUsage != um.Usage { // moved in during the month
				charge = strconv.FormatFloat(um.BilledUsage, 'f', -1, 64)
			}
		}
		p.Set("E", n, xlsx.Formula{Text: charge + "*$F$1", Value: amount}, cellMoney)
	}
	p.Set("F", n, e.unpaid(m, um, kindWater), cellNote)
	e.rent(p, n, m, um)
	on, paid := e.paid(func(pay Payment) bool { return pay.MonthID == m.ID && pay.UnitID == um.UnitID && pay.Kind == kindWater })
	p.Set("K", n, on, cellDay)
	p.Set("U", n, paid, cellMoney)
	since, deposit := e.tenant(um)
	p.Set("V", n, since, cellDate)
	p.Set("W", n, deposit, cellNote)
}

// rent fills the columns every unit has: unpaid rent, and this month's.
func (e *exporter) rent(p *xlsx.Page, n int, m Month, um UnitMonth) {
	note := e.unpaid(m, um, kindRent)
	if um.ShortStays {
		note = strings.TrimSuffix("Short stays, "+note, ", ")
	} else if um.TenancyID == nil {
		note = strings.TrimSuffix("Moved out, "+note, ", ")
	}
	p.Set("G", n, note, cellUnpaid)
	on, paid := e.paid(func(pay Payment) bool {
		return pay.MonthID == m.ID && pay.UnitID == um.UnitID && pay.Kind == kindRent && pay.OverdueID == nil
	})
	p.Set("H", n, on, cellDay)
	p.Set("I", n, paid, cellMoney)
}

// paid is when, and how much: "=5500+1000" when it came in parts.
func (e *exporter) paid(which func(Payment) bool) (on, amount any) {
	var parts []string
	var sum float64
	last := ""
	for _, p := range e.b.Payments {
		if which(p) && p.Amount > 0 {
			parts = append(parts, strconv.FormatFloat(p.Amount, 'f', -1, 64))
			sum += p.Amount
			last = max(last, p.PaidOn)
		}
	}
	switch len(parts) {
	case 0:
		return nil, nil
	case 1:
		return dateCell(last), sum
	}
	return dateCell(last), xlsx.Formula{Text: strings.Join(parts, "+"), Value: round2(sum)}
}

// unpaid is what is still owed today from before the month, as
// "P159 Nov'24 + P70 May'26 bal".
func (e *exporter) unpaid(m Month, um UnitMonth, kind string) string {
	var out []string
	for _, o := range e.b.Overdue {
		if o.UnitID != um.UnitID || o.Kind != kind || o.Left <= 0 || !monthBefore(o.Month, m.Name) {
			continue
		}
		s := "P" + strconv.FormatFloat(o.Left, 'f', -1, 64) + " " + strings.ReplaceAll(o.Month, " ", "")
		if o.Left < o.Amount || strings.Contains(o.Note, "bal") {
			s += " bal"
		}
		if o.TenancyID != nil && (um.TenancyID == nil || *o.TenancyID != *um.TenancyID) {
			s += " (old tenant)"
		}
		out = append(out, s)
	}
	return strings.Join(out, " + ")
}

// monthBefore compares names such as "Dec '26". One it can't read counts.
func monthBefore(a, b string) bool {
	x, err1 := time.Parse("Jan '06", a)
	y, err2 := time.Parse("Jan '06", b)
	return err1 != nil || err2 != nil || x.Before(y)
}

func (e *exporter) tenant(um UnitMonth) (since, deposit any) {
	if um.TenancyID == nil {
		return nil, nil
	}
	t := e.tenancies[*um.TenancyID]
	text := strings.TrimSpace(strings.Trim(t.Deposit, "₱"))
	if text != "" && text[0] >= '0' && text[0] <= '9' {
		text = "Dep. " + text
	}
	if t.DepositLeft > 0 {
		text += fmt.Sprintf(" (%s unpaid)", pesos(t.DepositLeft))
	}
	return dateCell(t.MovedIn), strings.TrimSpace(text)
}

// label is a unit's name with its rent in thousands, as in "1A (N7+P0.5)".
func (e *exporter) label(um UnitMonth) string {
	name := e.units[um.UnitID].Code
	if um.Water == waterBilled {
		name = strings.TrimPrefix(name, e.prefix)
	}
	if um.Rent <= 0 {
		return name
	}
	short := func(v float64) string {
		if v >= 100000 {
			return strconv.FormatFloat(v, 'f', -1, 64)
		}
		return strconv.FormatFloat(v/1000, 'f', -1, 64)
	}
	if um.Extra <= 0 {
		return name + " (N" + short(um.Rent) + ")"
	}
	extra := strconv.FormatFloat(um.Extra, 'f', -1, 64)
	if um.Extra <= 2000 { // 2.5 would read as 250
		extra = short(um.Extra)
	}
	return name + " (N" + short(um.Rent) + "+P" + extra + ")"
}

func (e *exporter) property(u Unit) string {
	for _, p := range e.b.Properties {
		if p.ID == u.PropertyID {
			return p.Name
		}
	}
	return ""
}

// detail is the slips to print, a column for each floor.
func (e *exporter) detail(m Month) xlsx.Page {
	e.month(m) // for where each unit is
	p := xlsx.Page{Name: "Detail", Widths: map[string]float64{}}
	var floors []string
	units := map[string][]UnitMonth{}
	for _, um := range m.Units {
		if um.Water != waterBilled || um.TenancyID == nil {
			continue
		}
		f := e.units[um.UnitID].Section
		if !slices.Contains(floors, f) {
			floors = append(floors, f)
		}
		units[f] = append(units[f], um)
	}
	pairs := [][2]string{{"A", "B"}, {"E", "F"}, {"I", "J"}, {"M", "N"}}
	for _, c := range pairs {
		p.Widths[c[0]], p.Widths[c[1]] = 27, 25
	}
	for _, c := range []string{"C", "D", "G", "H", "K", "L"} {
		p.Widths[c] = 3
	}
	top := 1
	for i := 0; i < len(floors); i += len(pairs) {
		most := 0
		for j, f := range floors[i:min(i+len(pairs), len(floors))] {
			most = max(most, len(units[f]))
			for k, um := range units[f] {
				e.slip(&p, pairs[j], top+k*10, m, um)
			}
		}
		top += most * 10
	}
	return p
}

func (e *exporter) slip(p *xlsx.Page, cols [2]string, n int, m Month, um UnitMonth) {
	from := "'" + strings.ReplaceAll(tab(m), "'", "''") + "'!"
	at := func(col string) string { return from + col + strconv.Itoa(e.at[um.UnitID]) }
	cell := func(row int) string { return cols[1] + strconv.Itoa(n+row) }
	var present any = ""
	if um.Present != nil {
		present = *um.Present
	}
	usage := xlsx.Formula{Text: at("D"), Value: um.BilledUsage}
	if um.BilledUsage != um.Usage {
		usage.Text = strconv.FormatFloat(um.BilledUsage, 'f', -1, 64)
	}
	for i, line := range []struct {
		name  string
		value any
		style xlsx.Style
	}{
		{"Unit #", e.units[um.UnitID].Code, xlsx.Style{Border: true, Bold: true}},
		{"Period Covered", m.Label, cellBox},
		{"Present Meter Reading", xlsx.Formula{Text: at("B"), Value: present}, cellBox},
		{"Previous Meter Reading", xlsx.Formula{Text: at("C"), Value: um.Previous}, cellBox},
		{"Total Usage (cu. m.)", usage, cellBox},
		{"Price Rate (P / cu. m.)", xlsx.Formula{Text: from + "$F$1", Value: rate(m)}, cellMoney},
		{"Amount to be paid to me(P)", xlsx.Formula{Text: cell(4) + "*" + cell(5), Value: um.WaterCharge.Due}, cellTotal},
		{"Water O/Due", xlsx.Formula{Text: at("F") + `&""`, Value: e.unpaid(m, um, kindWater)}, cellNote},
		{"Rent Overdue", xlsx.Formula{Text: at("G") + `&""`, Value: e.unpaid(m, um, kindRent)}, cellNote},
	} {
		p.Set(cols[0], n+i, line.name, cellBox)
		p.Set(cols[1], n+i, line.value, line.style)
	}
}

func (e *exporter) payments() xlsx.Page {
	p := xlsx.Page{Name: "Payments", Freeze: 1, Widths: map[string]float64{"A": 14, "B": 12, "C": 17, "D": 11, "E": 12, "F": 30}}
	for i, name := range []string{"Date paid", "Unit", "For", "Month", "Amount", "Note"} {
		p.Set(string(rune('A'+i)), 1, name, cellHead)
	}
	months := map[int64]string{}
	for _, m := range e.b.Months {
		months[m.ID] = m.Name
	}
	kinds := map[string]string{kindWater: "Water", kindRent: "Rent", kindDeposit: "Security deposit"}
	for i, pay := range e.b.Payments {
		month := pay.OverdueMonth
		if pay.OverdueID == nil {
			month = months[pay.MonthID]
		}
		n := i + 2
		p.Set("A", n, dateCell(pay.PaidOn), cellDate)
		p.Set("B", n, e.units[pay.UnitID].Code, cellBox)
		p.Set("C", n, kinds[pay.Kind], cellBox)
		p.Set("D", n, month, cellBox)
		p.Set("E", n, pay.Amount, cellMoney)
		p.Set("F", n, pay.Note, cellNote)
	}
	return p
}

// money lists the income and expenses typed in by hand.
func (e *exporter) money() xlsx.Page {
	p := xlsx.Page{Name: "Income and expenses", Freeze: 1, Widths: map[string]float64{"A": 14, "B": 11, "C": 24, "D": 12, "E": 20, "F": 30}}
	for i, name := range []string{"Date", "Type", "For", "Amount", "Every month", "Note"} {
		p.Set(string(rune('A'+i)), 1, name, cellHead)
	}
	kinds := map[string]string{moneyIncome: "Income", moneyExpense: "Expense"}
	for i, m := range e.b.Money {
		n, every := i+2, ""
		if m.Monthly {
			every = "Yes"
			if m.LastMonth != "" {
				every = "Until " + m.LastMonth
			}
		}
		p.Set("A", n, dateCell(m.On), cellDate)
		p.Set("B", n, kinds[m.Kind], cellBox)
		p.Set("C", n, m.Name, cellBox)
		p.Set("D", n, m.Amount, cellMoney)
		p.Set("E", n, every, cellBox)
		p.Set("F", n, m.Note, cellNote)
	}
	return p
}

func sumOf(col string, from, to int, value float64) any {
	if to < from {
		return value
	}
	return xlsx.Formula{Text: fmt.Sprintf("SUM(%s%d:%s%d)", col, from, col, to), Value: round2(value)}
}

// dateCell is a stored date as one; old records can have free text.
func dateCell(s string) any {
	if d, err := time.Parse(time.DateOnly, s); err == nil {
		return d
	}
	return s
}

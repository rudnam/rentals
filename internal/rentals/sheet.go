package rentals

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/rudnam/rentals/internal/xlsx"
)

// This file reads the water computation spreadsheet that the app replaces: a
// sheet for each month, named like "Nov11Dec10_26", with
//
//   - the title in A1 and the cut-off date in H1;
//   - a row for each unit with an in-house meter, down to "Total": A name and
//     rent, B present and C previous reading, F unpaid water, G unpaid rent or
//     a note, H rent paid on, I rent paid, J an amount beside it, K water paid on, U water paid,
//     V (or W) moved in;
//   - the water bills, down to the next "Total": A name, C cu.m, E amount;
//   - a row for each unit with only rent: A name, G to I as above, K moved in;
//   - for a unit rented for short stays, each amount received from K on instead,
//     which can go on in the next row, or "Short stays" in G when there is none.
//
// People keep these by hand, copying last month's sheet to start the next, so
// a date that hasn't changed since the sheet before isn't a new payment, and
// years are often wrong around January.

var (
	sheetName  = regexp.MustCompile(`([A-Z][a-z]{2})(\d{1,2})([A-Z][a-z]{2})(\d{1,2})_(\d{2})`)
	monthWords = regexp.MustCompile(`(?i)(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*`)
	unitName   = regexp.MustCompile(`^(\d+[A-Za-z]|[A-Za-z][\w-]*)`)
	baseRent   = regexp.MustCompile(`\(\s*N?\s*(\d+(?:\.\d+)?)\s*k?`)
	extraRent  = regexp.MustCompile(`^\s*\)?\s*[+(]\s*P?\s*(\d*\.?\d+)\s*k?\s*\)`)
	amountText = regexp.MustCompile(`(?i)(\d[\d,]*(?:\.\d+)?)\s*(k\b)?`)
	numberDate = regexp.MustCompile(`^(\d{1,2})/(\d{1,2})/?(\d{4})$`)
	textDate   = regexp.MustCompile(`(?i)\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})\s*,?\s*(?:'\s*(\d{2})|(\d{4}))`)
	depositRe  = regexp.MustCompile(`(?i)dep\w*\.?\s*([\d,]+)`)
	slipName   = regexp.MustCompile(`^([A-Za-z]+-)(\d+[A-Za-z])$`)
	movedOut   = regexp.MustCompile(`(?i)moved?[ -]*out`)
	shortStays = regexp.MustCompile(`(?i)short[ -]*stay`)
)

// row is a unit's line on one sheet.
type row struct {
	code    string
	metered bool
	label   float64 // the rent in its name, with extra; 0 if none
	extra   float64
	cell    func(col string) xlsx.Cell
	n       int
	short   bool
	got     []float64 // what short stays paid
}

type sheet struct {
	month MonthInput
	name  string // "Dec '26"
	from  time.Time
	to    time.Time
	bills []WaterBill
	rows  map[string]*row
	order []string
}

// sheetReader turns the sheets into an Import.
type sheetReader struct {
	sheets   []sheet
	building string
	prefix   string // what the slips put before "1A"
	out      Import
	// for the notes
	dates, partial, unpaidNow, credit, extras, left, assumed, labels, beside, skipped, shorts []string
	cutOffs                                                                                   int
}

// ReadSpreadsheet understands the workbook or says why it can't.
func ReadSpreadsheet(data []byte) (Import, error) {
	book, err := xlsx.Read(data)
	if err != nil {
		return Import{}, bad("This isn't an Excel file. Choose the one that ends in .xlsx.")
	}
	r := &sheetReader{}
	if err := r.months(book); err != nil {
		return Import{}, err
	}
	r.units()
	r.notes()
	return r.out, nil
}

func (r *sheetReader) months(book []xlsx.Sheet) error {
	for _, s := range book {
		name := sheetName.FindStringSubmatch(s.Name)
		if name == nil {
			for _, c := range s.Cells {
				if m := slipName.FindStringSubmatch(c.Text); m != nil {
					r.prefix = m[1]
				}
			}
			continue
		}
		from, err1 := time.Parse("Jan 2 06", name[1]+" "+name[2]+" "+name[5])
		to, err2 := time.Parse("Jan 2 06", name[3]+" "+name[4]+" "+name[5])
		if err1 != nil || err2 != nil {
			continue
		}
		if len(r.sheets) > 0 { // a name that kept last year's number
			for before := r.sheets[len(r.sheets)-1].to; !to.After(before); {
				from, to = from.AddDate(1, 0, 0), to.AddDate(1, 0, 0)
			}
		}
		if from.After(to) {
			from = from.AddDate(-1, 0, 0)
		}
		m := sheet{from: from, to: to, name: to.Format("Jan '06"), rows: map[string]*row{}}
		m.month = MonthInput{StartsOn: from.Format(time.DateOnly), EndsOn: to.Format(time.DateOnly)}
		m.month.CutOffOn = r.cutOff(s.Cells["H1"], to).Format(time.DateOnly)
		if t := s.Cells["A1"].Text; t != "" {
			if i := strings.Index(strings.ToLower(t), " water"); i > 0 {
				t = t[:i]
			}
			r.building = t
		}
		m.read(s)
		if len(m.bills) == 0 || len(m.rows) == 0 {
			return bad("The sheet %q isn't laid out like the others.", s.Name)
		}
		r.sheets = append(r.sheets, m)
	}
	if n := len(r.sheets); n > 0 {
		// The sheets say the 19th; rent and water are now due by the 20th.
		m := &r.sheets[n-1]
		m.month.CutOffOn = max(m.month.CutOffOn, m.to.AddDate(0, 0, 20-m.to.Day()).Format(time.DateOnly))
	}
	if len(r.sheets) == 0 {
		return bad("No monthly sheets were found. Their names should look like Nov11Dec10_26.")
	}
	if r.building == "" {
		r.building = "Building"
	}
	return nil
}

// cutOff is in the five weeks after the month ends. When the sheet kept an
// old one, its day is moved there.
func (r *sheetReader) cutOff(c xlsx.Cell, to time.Time) time.Time {
	if !isDay(c) {
		return to.AddDate(0, 0, 10)
	}
	d := c.Date()
	if d.After(to) && d.Before(to.AddDate(0, 0, 36)) {
		return d
	}
	r.cutOffs++
	d = time.Date(to.Year(), to.Month(), d.Day(), 0, 0, 0, 0, time.UTC)
	if !d.After(to) {
		d = d.AddDate(0, 1, 0)
	}
	return d
}

func (m *sheet) read(s xlsx.Sheet) {
	part := 0 // meters, bills, rent only
	var stays *row
	for n := 3; n <= 300; n++ {
		at := func(col string) xlsx.Cell { return s.Cells[col+strconv.Itoa(n)] }
		a := at("A").Text
		switch {
		case a == "":
			if stays != nil && stays.n+1 == n {
				stays.got = append(stays.got, received(at)...)
			}
			continue
		case strings.EqualFold(a, "total"):
			part++
			continue
		case part == 1:
			if amount := at("E").Number; amount > 0 {
				m.bills = append(m.bills, WaterBill{Name: a, Usage: at("C").Number, Amount: amount})
			}
			continue
		}
		code := unitName.FindString(a)
		if code == "" || m.rows[code] != nil {
			continue
		}
		u := &row{code: code, metered: part == 0, cell: at, n: n}
		if k := at("K"); part > 1 && (shortStays.MatchString(at("G").Text) || at("H") == (xlsx.Cell{}) && k.Number > 0 && !isDay(k)) {
			u.short, u.got = true, received(at)
			stays = u
		}
		u.label, u.extra = labelRent(a)
		m.rows[code] = u
		m.order = append(m.order, code)
	}
}

// received is the amounts from K on.
func received(at func(col string) xlsx.Cell) []float64 {
	var out []float64
	for n := 11; n <= 200; n++ {
		if c := at(xlsx.Column(n)); c.Text == "" && c.Number > 0 {
			out = append(out, round2(c.Number))
		}
	}
	return out
}

// labelRent reads the rent and extra in names like "4B(N6.5+P.5)": thousands,
// or hundreds as in "+P5" and "+500".
func labelRent(name string) (total, extra float64) {
	at := baseRent.FindStringSubmatchIndex(name)
	if at == nil {
		return 0, 0
	}
	base, _ := strconv.ParseFloat(name[at[2]:at[3]], 64)
	if base < 100 {
		base *= 1000
	}
	if m := extraRent.FindStringSubmatch(name[at[1]:]); m != nil {
		extra, _ = strconv.ParseFloat(m[1], 64)
		switch {
		case extra <= 2:
			extra *= 1000
		case extra < 100:
			extra *= 100
		}
	}
	return base + extra, extra
}

func isDay(c xlsx.Cell) bool { return c.Text == "" && c.Number > 30000 && c.Number < 80000 }

// date reads a date cell, or one typed as text. ok is false for anything else.
func date(c xlsx.Cell) (time.Time, bool) {
	if isDay(c) {
		return c.Date(), true
	}
	if m := numberDate.FindStringSubmatch(c.Text); m != nil {
		d, err := time.Parse("1/2/2006", m[1]+"/"+m[2]+"/"+m[3])
		return d, err == nil
	}
	if m := textDate.FindStringSubmatch(c.Text); m != nil {
		year := m[4]
		if year == "" {
			year = "20" + m[3]
		}
		d, err := time.Parse("Jan 2 2006", strings.ToUpper(m[1][:1])+strings.ToLower(m[1][1:3])+" "+m[2]+" "+year)
		return d, err == nil
	}
	return time.Time{}, false
}

// near gives d, or the same day a year off when only that is within days of
// the sheet's month.
func (m *sheet) near(d time.Time, before, after int) (at time.Time, ok bool) {
	for _, years := range []int{0, -1, 1} {
		at := d.AddDate(years, 0, 0)
		if !at.Before(m.from.AddDate(0, 0, -before)) && !at.After(m.to.AddDate(0, 0, after)) {
			return at, true
		}
	}
	return d, false
}

// paid is the date in col, if it's new on this sheet.
func (r *sheetReader) paid(i int, u *row, col string) (time.Time, bool) {
	c := u.cell(col)
	d, ok := date(c)
	if !ok || (i > 0 && r.sheets[i-1].rows[u.code] != nil && r.sheets[i-1].rows[u.code].cell(col) == c) {
		return d, false
	}
	at, near := r.sheets[i].near(d, 45, 45)
	if near && !at.Equal(d) {
		r.dates = append(r.dates, fmt.Sprintf("%s %s", r.name(u.code), at.Format("Jan 2, 2006")))
	}
	return at, near
}

func (r *sheetReader) units() {
	last := r.sheets[len(r.sheets)-1]
	r.out.Months = make([]ImportMonth, len(r.sheets))
	for i, s := range r.sheets {
		r.out.Months[i] = ImportMonth{MonthInput: s.month, Bills: s.bills}
	}
	skipped := map[string]bool{}
	for _, s := range r.sheets {
		for _, code := range s.order {
			seen := 0
			for _, other := range r.sheets {
				if other.rows[code] != nil {
					seen++
				}
			}
			// One that is gone, or that is only a line jotted on the last sheet.
			if !skipped[code] && (last.rows[code] == nil || (seen == 1 && len(r.sheets) > 1 && !last.rows[code].short)) {
				skipped[code] = true
				r.skipped = append(r.skipped, s.rows[code].cell("A").Text)
			}
		}
	}
	for _, code := range last.order {
		if !skipped[code] {
			r.unit(code)
		}
	}
}

// name is what the unit is called in the app: as on the printed slips.
func (r *sheetReader) name(code string) string {
	if code[0] >= '0' && code[0] <= '9' {
		return r.prefix + code
	}
	return strings.ReplaceAll(code, "_", "-")
}

func (r *sheetReader) unit(code string) {
	var months []int // that have it, without gaps to the last
	for i := len(r.sheets) - 1; i >= 0 && r.sheets[i].rows[code] != nil; i-- {
		months = append([]int{i}, months...)
	}
	first := r.sheets[months[0]].rows[code]
	u := ImportUnit{Code: r.name(code), Property: r.building, Water: waterOwn}
	switch {
	case first.metered && code[0] >= '0' && code[0] <= '9':
		u.Water, u.Section = waterBilled, floor(code)
	case first.metered: // a meter for the building's own use
		u.Water, u.Section = waterCommon, "Building"
	default:
		group, _, _ := strings.Cut(code, "-")
		if !strings.EqualFold(group, strings.TrimSuffix(r.prefix, "-")) {
			u.Property = group
		} else {
			u.Property += ", rent only"
		}
	}

	if r.sheets[len(r.sheets)-1].rows[code].short {
		u.ShortStays = true
		for _, i := range months {
			s := &r.sheets[i]
			um := ImportUnitMonth{Code: u.Code}
			for _, amount := range s.rows[code].got {
				um.Payments = append(um.Payments, ImportPayment{Kind: kindRent, Amount: amount, PaidOn: s.month.EndsOn})
			}
			r.out.Months[i].Units = append(r.out.Months[i].Units, um)
		}
		r.shorts = append(r.shorts, u.Code)
		r.out.Units = append(r.out.Units, u)
		return
	}
	stays := r.moves(code, months, &u)
	rents := r.rents(code, months, stays)
	byMonth := map[string]float64{}
	latest := len(r.sheets) - 1
	var excess float64
	for k, i := range months {
		s, line := &r.sheets[i], r.sheets[i].rows[code]
		um := ImportUnitMonth{Code: u.Code, Rent: rents[k], MovedOut: stays[k].out, MovedIn: stays[k].in, Deposit: stays[k].deposit}
		if line.extra > 0 && line.extra < um.Rent && um.Rent == line.label {
			um.Rent, um.Extra, u.ExtraLabel = um.Rent-line.extra, line.extra, "Parking"
		}
		byMonth[s.name] = rents[k]
		if line.metered {
			um.Previous = line.cell("C").Number
			present := line.cell("B").Number
			if c := line.cell("B"); c == (xlsx.Cell{}) && um.Previous > 0 || c.Text != "" {
				present = um.Previous
			}
			if present < um.Previous {
				r.note("%s: the %s reading is lower than the one before it, so its use counts as 0.", u.Code, s.name)
				present = um.Previous
			}
			um.Present = &present
		}
		if on, ok := r.paid(i, line, "H"); ok && !stays[k].vacant {
			if amount := line.cell("I").Number; amount > 0 {
				um.Payments = append(um.Payments, ImportPayment{Kind: kindRent, Amount: amount, PaidOn: on.Format(time.DateOnly)})
				if i == latest && amount < rents[k] {
					r.partial = append(r.partial, fmt.Sprintf("%s paid %s of %s", u.Code, pesos(amount), pesos(rents[k])))
				}
				if stays[k].in == "" && k > 0 && amount > rents[k] {
					excess += amount - rents[k]
				}
			}
		}
		if i == latest && !stays[k].vacant && rents[k] > 0 && !slices.ContainsFunc(um.Payments, func(p ImportPayment) bool { return p.Kind == kindRent }) {
			r.unpaidNow = append(r.unpaidNow, u.Code)
		}
		if line.metered && k > 0 {
			amount := line.cell("U")
			if on, ok := r.paid(i, line, "K"); ok && amount.Text == "" {
				p := ImportPayment{Kind: kindWater, PaidOn: on.Format(time.DateOnly)}
				if !isDay(amount) {
					p.Amount = round2(amount.Number)
				}
				um.Payments = append(um.Payments, p)
			}
		}
		r.out.Months[i].Units = append(r.out.Months[i].Units, um)
	}
	if line := r.sheets[latest].rows[code]; line.metered && line.cell("J").Text == "" && !isDay(line.cell("J")) && line.cell("J").Number > 0 {
		r.extras = append(r.extras, fmt.Sprintf("%s %s", u.Code, pesos(line.cell("J").Number)))
	}
	if excess >= 1 {
		r.credit = append(r.credit, fmt.Sprintf("%s %s", u.Code, pesos(excess)))
	}
	if n := len(months) - 1; u.Water != waterCommon && r.sheets[latest].rows[code].label > 0 && r.sheets[latest].rows[code].label != rents[n] {
		r.labels = append(r.labels, fmt.Sprintf("%s says %s and paid %s", u.Code, pesos(r.sheets[latest].rows[code].label), pesos(rents[n])))
	}
	r.out.Units = append(r.out.Units, u)
	r.debts(u.Code, r.sheets[latest].rows[code], byMonth, rents[len(rents)-1])
}

func floor(code string) string {
	n, _ := strconv.Atoi(strings.TrimRight(code, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"))
	suffix := "th"
	if n%100 < 11 || n%100 > 13 {
		switch n % 10 {
		case 1:
			suffix = "st"
		case 2:
			suffix = "nd"
		case 3:
			suffix = "rd"
		}
	}
	return fmt.Sprintf("%d%s floor", n, suffix)
}

// stay is what happened to the unit's tenant in a month.
type stay struct {
	out, in, deposit string
	vacant           bool // at the end of it
}

// moves finds who came and went. Dates are when the sheet says a tenant moved
// in; it doesn't give the day one left.
func (r *sheetReader) moves(code string, months []int, u *ImportUnit) []stay {
	out := make([]stay, len(months))
	vacant := false
	var movedIn time.Time
	for k, i := range months {
		s, line := &r.sheets[i], r.sheets[i].rows[code]
		var c xlsx.Cell
		cols := []string{"V", "W"}
		if !line.metered {
			cols = []string{"K"}
		}
		for _, col := range cols {
			if _, ok := date(line.cell(col)); ok && c == (xlsx.Cell{}) {
				c = line.cell(col)
			}
		}
		note := line.cell("G").Text
		since, dated := date(c)
		at, recent := s.near(since, 14, 20)
		recent = recent && dated
		if k == 0 {
			vacant = movedOut.MatchString(note)
			u.Vacant = vacant
			out[k].vacant = vacant
			if !vacant && dated {
				u.MovedIn = since.Format(time.DateOnly)
				movedIn = since
			}
			if !vacant {
				u.Deposit = deposit(line)
			}
			continue
		}
		before := r.sheets[months[k-1]].rows[code]
		if movedOut.MatchString(note) {
			if !vacant {
				out[k].out = s.month.EndsOn
				r.left = append(r.left, fmt.Sprintf("%s (%s)", u.Code, s.name))
			}
			vacant = true
			out[k].vacant = true
			continue
		}
		rentOn, fresh := date(line.cell("H"))
		if fresh {
			rentOn, fresh = s.near(rentOn, 45, 45)
		}
		fresh = fresh && line.cell("H") != before.cell("H")
		// A date copied from the sheet before is the same tenant's.
		changed := true
		for _, col := range cols {
			if line.cell(col) == c {
				changed = before.cell(col) != c
				break
			}
		}
		in, moved := at, changed && recent && !at.Equal(movedIn)
		if moved && !vacant && movedIn.IsZero() && at.Before(s.from) {
			moved = false
		}
		if vacant && !moved {
			in, moved = s.from, true
			if fresh {
				in = rentOn
			}
		}
		// Marked new, with a deposit in the payment and none of the old debts.
		if !moved && fresh && strings.EqualFold(note, "new") && !strings.EqualFold(before.cell("G").Text, "new") &&
			line.cell("F").Text == "" && line.cell("I").Number >= 1.8*line.label && line.label > 0 {
			in, moved = rentOn, true
		}
		if moved {
			if !vacant {
				out[k].out = in.AddDate(0, 0, -1).Format(time.DateOnly)
			}
			out[k].in = in.Format(time.DateOnly)
			out[k].deposit = deposit(line)
			movedIn, vacant = in, false
			continue
		}
		if movedIn.IsZero() && dated && u.MovedIn == "" && !u.Vacant {
			u.MovedIn, movedIn = since.Format(time.DateOnly), since // written down later
		}
	}
	return out
}

func deposit(line *row) string {
	for _, col := range []string{"U", "V", "W"} {
		if m := depositRe.FindStringSubmatch(line.cell(col).Text); m != nil {
			return "₱" + m[1]
		}
	}
	return ""
}

// rents works out each month's rent. What was paid says it best, except when
// it includes a deposit, an advance or only part; then it's the rent in the
// unit's name, or the one before.
func (r *sheetReader) rents(code string, months []int, stays []stay) []float64 {
	paid := make([]float64, len(months)) // 0 where nothing new was paid
	for k, i := range months {
		line := r.sheets[i].rows[code]
		if d, ok := date(line.cell("H")); ok && (k == 0 || r.sheets[i-1].rows[code].cell("H") != line.cell("H")) {
			if _, ok := r.sheets[i].near(d, 45, 45); ok {
				paid[k] = line.cell("I").Number
			}
		}
	}
	out := make([]float64, len(months))
	var tenantBefore float64
	for start := 0; start < len(months); {
		end := start + 1
		for end < len(months) && stays[end].in == "" {
			end++
		}
		var before float64
		for k := start; k < end; k++ {
			label := r.sheets[months[k]].rows[code].label
			p := paid[k]
			again := (k > start && paid[k-1] == p) || (k+1 < end && paid[k+1] == p)
			relabelled := k > start && label != r.sheets[months[k-1]].rows[code].label
			switch {
			case p > 0 && (p == before || p == label):
				out[k] = p
			case before > 0 && math.Abs(p-before) <= before*0.02:
				out[k] = before
			case p > 0 && again && !(before > 0 && p >= 2*before):
				out[k] = p
			case label > 0 && (before == 0 || relabelled):
				out[k] = label
			case before > 0:
				out[k] = before
			default:
				out[k] = usual(paid[start:end])
				if tenantBefore > 0 && out[k] >= 1.8*tenantBefore { // with a deposit
					out[k] = tenantBefore
				}
			}
			before = out[k]
		}
		tenantBefore = before
		start = end
	}
	return out
}

// usual is the amount paid most often, or the lowest of those.
func usual(paid []float64) float64 {
	count := map[float64]int{}
	var best float64
	for _, p := range paid {
		if p > 0 {
			count[p]++
		}
	}
	for p, n := range count {
		if best == 0 || n > count[best] || (n == count[best] && p < best) {
			best = p
		}
	}
	return best
}

// debts reads what the last sheet says is unpaid.
func (r *sheetReader) debts(code string, line *row, rents map[string]float64, rent float64) {
	this := r.sheets[len(r.sheets)-1].name
	add := func(kind string, items []owed) {
		var assumed []string
		for _, o := range items {
			if o.month == this {
				continue // the month itself is simply not paid yet
			}
			if kind == kindRent && o.amount == 0 {
				o.amount = rents[o.month]
				if o.amount == 0 {
					o.amount = rent
					assumed = append(assumed, o.month)
				}
				if o.half {
					o.amount, o.note = o.amount/2, "half"
				}
			}
			if o.amount <= 0 {
				r.note("%s: the sheet says %s %s is unpaid, but not how much. Add it by hand.", code, o.month, kind)
				continue
			}
			r.out.Overdue = append(r.out.Overdue, ImportOverdue{Code: code, Kind: kind, Month: o.month, Amount: round2(o.amount), Note: o.note})
		}
		if len(assumed) > 0 {
			r.assumed = append(r.assumed, code)
		}
	}
	if line.metered {
		add(kindWater, unpaid(line.cell("F").Text))
	}
	add(kindRent, unpaid(line.cell("G").Text))
	if !line.metered {
		if t := line.cell("B").Text; t != "" {
			r.beside = append(r.beside, fmt.Sprintf("“%s” beside %s", t, code))
		}
	}
}

type owed struct {
	month  string
	amount float64
	half   bool
	note   string
}

// unpaid reads notes like "P159 Nov'24 +P70 May'26 bal" and
// "May '22, Sep'23 3k rent, Jan (1/2mo)".
func unpaid(text string) []owed {
	var out []owed
	parts := strings.FieldsFunc(text, func(c rune) bool { return c == '+' || c == ',' || c == '\n' })
	for _, part := range parts {
		low := strings.ToLower(part)
		if strings.Contains(low, "adv") || strings.Contains(low, "excess") || strings.Contains(low, "-p") {
			continue
		}
		var items []owed
		rest := ""
		for {
			at := monthWords.FindStringSubmatchIndex(part)
			if at == nil {
				rest += " " + part
				break
			}
			rest += " " + part[:at[0]]
			o := owed{month: strings.ToUpper(part[at[2]:at[2]+1]) + strings.ToLower(part[at[2]+1:at[3]])}
			part = part[at[1]:]
			after := strings.TrimLeft(part, " .'’")
			digits := 0
			for digits < len(after) && after[digits] >= '0' && after[digits] <= '9' {
				digits++
			}
			if digits == 2 {
				o.month += " '" + after[:2]
				part = after[2:]
			}
			items = append(items, o)
		}
		if len(items) == 0 {
			continue
		}
		last := &items[len(items)-1]
		if strings.Contains(rest, "1/2") {
			last.half = true
		} else if m := amountText.FindStringSubmatch(rest); m != nil {
			last.amount, _ = strconv.ParseFloat(strings.ReplaceAll(m[1], ",", ""), 64)
			if m[2] != "" {
				last.amount *= 1000
			}
		}
		if strings.Contains(low, "bal") {
			last.note = "bal"
		}
		for _, o := range items {
			i := slices.IndexFunc(out, func(x owed) bool { return x.month == o.month })
			if i < 0 {
				out = append(out, o)
			} else {
				out[i].amount += o.amount
			}
		}
	}
	return out
}

func (r *sheetReader) note(format string, args ...any) {
	r.out.Notes = append(r.out.Notes, fmt.Sprintf(format, args...))
}

// notes puts what matters most now first.
func (r *sheetReader) notes() {
	last := r.sheets[len(r.sheets)-1]
	list := func(items []string, format string, args ...any) {
		if len(items) > 0 {
			r.note(format, append(args, strings.Join(items, ", "))...)
		}
	}
	list(r.unpaidNow, "No rent payment is written down for %s, so it shows as unpaid: %s.", last.name)
	list(r.shorts, "Set as short stays, with every amount beside it as a payment. The sheet has no dates for them, so each has its month's last day: %s.")
	list(r.partial, "Part of the %s rent shows as unpaid: %s.", last.name)
	list(r.labels, "The rent in the unit's name isn't what was paid. The app uses what was paid: %s.")
	list(r.assumed, "Some old unpaid rent has no amount in the sheet, so it counts the unit's rent now: %s.")
	list(r.beside, "These may be unpaid rent, but it isn't clear, so they were left out: %s.")
	list(r.skipped, "Not on every sheet, so left out. Add them as units if you still rent them out: %s.")
	list(r.extras, "An amount is written beside the rent, but it isn't counted. If they pay it every month, add it as the unit's extra charge: %s.")
	list(r.credit, "Paid more than the rent due at some point. Nothing is kept as an advance: %s.")
	for i := 1; i < len(r.sheets); i++ {
		if slices.Equal(r.sheets[i].bills, r.sheets[i-1].bills) {
			r.note("The %s water bills are the same as %s's. They may have been copied.", r.sheets[i].name, r.sheets[i-1].name)
		}
	}
	list(r.left, "The sheet doesn't give the day these tenants left, so it is the last of that month: %s.")
	list(r.dates, "These payment dates had the wrong year, now corrected: %s.")
	if r.cutOffs > 0 {
		r.note("%s had an old cut-off date, now moved to the right month.", many(r.cutOffs, "sheet"))
	}
}

// pesos is peso with thousands separated, for reading.
func pesos(v float64) string {
	s := peso(v)
	end := strings.IndexByte(s, '.')
	if end < 0 {
		end = len(s)
	}
	for i := end - 3; i > len("₱"); i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	return s
}

func many(n int, what string) string {
	if n == 1 {
		return "1 " + what
	}
	return fmt.Sprintf("%d %ss", n, what)
}

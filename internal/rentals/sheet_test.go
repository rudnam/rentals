package rentals_test

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/rentals"
	"github.com/rudnam/rentals/internal/testdb"
	"github.com/rudnam/rentals/internal/xlsx"
)

// workbook makes an .xlsx from sheets of "A1=text" and "B2=12.5" cells.
func workbook(t *testing.T, sheets ...[]string) []byte {
	t.Helper()
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	add := func(name, body string) {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprint(w, body)
	}
	var names, rels string
	for i, s := range sheets {
		names += fmt.Sprintf(`<sheet name="%s" r:id="r%d"/>`, s[0], i)
		rels += fmt.Sprintf(`<Relationship Id="r%d" Target="worksheets/s%d.xml"/>`, i, i)
		var cells string
		for _, c := range s[1:] {
			ref, v, _ := strings.Cut(c, "=")
			if v[0] >= '0' && v[0] <= '9' && !strings.ContainsAny(v, "ABCDEF(") {
				cells += fmt.Sprintf(`<c r="%s"><v>%s</v></c>`, ref, v)
			} else {
				cells += fmt.Sprintf(`<c r="%s" t="inlineStr"><is><t>%s</t></is></c>`, ref, v)
			}
		}
		add(fmt.Sprintf("xl/worksheets/s%d.xml", i), `<worksheet><sheetData><row>`+cells+`</row></sheetData></worksheet>`)
	}
	add("xl/workbook.xml", `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>`+names+`</sheets></workbook>`)
	add("xl/_rels/workbook.xml.rels", `<Relationships>`+rels+`</Relationships>`)
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

// Dates as Excel keeps them: 46000 is 2025-12-09.
func TestReadSpreadsheet(t *testing.T) {
	bills := []string{"A5=Total", "A7=Main", "C7=10", "E7=500", "A8=Total"}
	dec := append([]string{"Nov11Dec10_25",
		"A1=Sunrise Water computation", "H1=46010",
		"A3=1A (N5+P.5)", "B3=106", "C3=100", "G3=Mar'24, Apr'24 2k rent", "H3=45990", "I3=5500", "J3=500", "V3=45000",
		"A4=1B", "B4=54", "C4=50", "H4=45991", "I4=4000",
		"A10=Dma-A", "H10=45992", "I10=8000",
	}, bills...)
	// The year in the name wasn't changed, and neither was the cut-off date.
	jan := append([]string{"Copy of Dec11Jan10_25",
		"A1=Sunrise Water computation", "H1=46010",
		"A3=1A (N5+P.5)", "B3=112", "C3=106", "F3=P100 Dec'25 bal", "G3=Mar'24, Apr'24 2k rent", "H3=46385", "I3=5500", "J3=500", "K3=46020", "U3=200", "V3=45000",
		"A4=1B", "B4=58", "C4=54", "G4=New", "H4=46027", "I4=9000", "V4=46026",
		"A10=Dma-A", "G10=Jan'26 rent", "H10=45992", "I10=8000", // an old date: not paid again
		"A11=Suite", "I11=6000", "K11=1500.5", "U11=2500", "K12=1999.5", // short stays, which go on below
	}, bills...)
	in, err := rentals.ReadSpreadsheet(workbook(t, dec, jan, []string{"Detail", "B1=SR-1A"}))
	if err != nil {
		t.Fatal(err)
	}

	conn := testdb.Open(t)
	var user int64
	if err := conn.QueryRow(`INSERT INTO users (email, password_hash, created_at) VALUES ('a@example.com', '', ?) RETURNING id`, db.Now()).Scan(&user); err != nil {
		t.Fatal(err)
	}
	b, err := rentals.NewStore(conn).Import(context.Background(), user, "owner@example.com", in, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Months) != 2 || b.Months[1].StartsOn != "2025-12-11" || b.Months[1].EndsOn != "2026-01-10" || b.Months[1].CutOffOn != "2026-01-20" || b.Months[0].CutOffOn != "2025-12-19" {
		t.Fatalf("months: %+v", b.Months)
	}
	if s := b.Months[1].Units[3]; !s.ShortStays || s.RentCharge.Paid != 6000 || len(b.Months[0].Units) != 3 {
		t.Errorf("short stays: %+v", s)
	}
	if len(b.Units) != 4 || b.Units[0].Code != "SR-1A" || b.Units[0].Section != "1st floor" || b.Units[0].Rent != 5000 || b.Units[0].Extra != 500 || b.Units[2].Water != "own" {
		t.Fatalf("units: %+v", b.Units)
	}
	if len(b.Properties) != 3 || b.Properties[0].Name != "Sunrise" || b.Properties[1].Name != "Dma" {
		t.Errorf("properties: %+v", b.Properties)
	}
	jan26 := b.Months[1].Units
	if c := b.Months[0].Units[0].WaterCharge; c.Due != 300 || c.Left != 100 {
		t.Errorf("SR-1A's December water: %+v", c)
	}
	// Its payment was dated a year late.
	if c := jan26[0].RentCharge; c.Left != 0 || c.PaidOn != "2025-12-29" {
		t.Errorf("SR-1A's January rent: %+v", c)
	}
	// Half of what the new tenant paid is a deposit.
	if c := jan26[1].RentCharge; c.Due != 4000 || c.Paid != 4000 {
		t.Errorf("SR-1B's January rent: %+v", c)
	}
	if c := jan26[2].RentCharge; c.Due != 8000 || c.Paid != 0 {
		t.Errorf("Dma-A's January rent: %+v", c)
	}
	var moved bool
	for _, x := range b.Tenancies {
		moved = moved || (x.MovedIn == "2026-01-04" && x.UnitID == b.Units[1].ID)
	}
	if !moved || len(b.Tenancies) != 4 {
		t.Errorf("tenancies: %+v", b.Tenancies)
	}
	left := map[string]float64{}
	for _, o := range b.Overdue {
		left[o.Kind+" "+o.Month] = o.Left
	}
	if len(left) != 3 || left["water Dec '25"] != 100 || left["rent Mar '24"] != 5500 || left["rent Apr '24"] != 2000 {
		t.Errorf("overdue: %v", left)
	}
	if notes := strings.Join(in.Notes, "\n"); !strings.Contains(notes, "Dma-A") || !strings.Contains(notes, "extra charge: SR-1A ₱500") || !strings.Contains(notes, "wrong year") {
		t.Errorf("notes: %s", notes)
	}

	for name, data := range map[string][]byte{
		"text":        []byte("hello"),
		"other sheet": workbook(t, []string{"Budget", "A1=Food"}),
	} {
		if _, err := rentals.ReadSpreadsheet(data); err == nil {
			t.Errorf("%s was read", name)
		}
	}
}

// What's exported is laid out as the spreadsheet was, so it reads back the same.
func TestWriteSpreadsheet(t *testing.T) {
	present := func(v float64) *float64 { return &v }
	in := rentals.Import{
		Units: []rentals.ImportUnit{
			{Code: "SR-1A", Property: "Sunrise", Section: "1st floor", Water: "billed", ExtraLabel: "Parking", MovedIn: "2024-05-01", Deposit: "₱5,000"},
			{Code: "SR-1B", Property: "Sunrise", Section: "1st floor", Water: "billed", Vacant: true},
			{Code: "Dma-A", Property: "Dma", Water: "own"},
			{Code: "Suite", Property: "Suite", Water: "own", ShortStays: true},
		},
		Months: []rentals.ImportMonth{
			{
				MonthInput: rentals.MonthInput{StartsOn: "2026-10-11", EndsOn: "2026-11-10", CutOffOn: "2026-11-20"},
				Bills:      []rentals.WaterBill{{Name: "1A", Usage: 10, Amount: 500}},
				Units: []rentals.ImportUnitMonth{
					{Code: "SR-1A", Previous: 100, Present: present(106), Rent: 5000, Extra: 500, Payments: []rentals.ImportPayment{{Kind: "rent", Amount: 5500, PaidOn: "2026-10-30"}}},
					{Code: "SR-1B", Previous: 50, Present: present(54)},
					{Code: "Dma-A", Rent: 8000, Payments: []rentals.ImportPayment{{Kind: "rent", Amount: 8000, PaidOn: "2026-11-02"}}},
				},
			},
			{
				MonthInput: rentals.MonthInput{StartsOn: "2026-11-11", EndsOn: "2026-12-10", CutOffOn: "2026-12-20"},
				Bills:      []rentals.WaterBill{{Name: "1A", Usage: 9, Amount: 450}},
				Units: []rentals.ImportUnitMonth{
					{Code: "SR-1A", Previous: 106, Present: present(112), Rent: 5000, Extra: 500, Payments: []rentals.ImportPayment{
						{Kind: "rent", Amount: 3000, PaidOn: "2026-11-28"}, {Kind: "rent", Amount: 2500, PaidOn: "2026-12-01"}, {Kind: "water", Amount: 200, PaidOn: "2026-12-01"},
					}},
					{Code: "SR-1B", Previous: 54, Present: present(54)},
					{Code: "Dma-A", Rent: 8000},
					{Code: "Suite", Payments: []rentals.ImportPayment{{Kind: "rent", Amount: 1703.42, PaidOn: "2026-12-10"}, {Kind: "rent", Amount: 31000, PaidOn: "2026-12-10"}}},
				},
			},
		},
		Overdue: []rentals.ImportOverdue{
			{Code: "SR-1A", Kind: "water", Month: "Nov '26", Amount: 100},
			{Code: "SR-1A", Kind: "rent", Month: "Mar '25", Amount: 2000},
		},
	}
	load := func(email string, in rentals.Import) rentals.Book {
		t.Helper()
		conn := testdb.Open(t)
		var user int64
		if err := conn.QueryRow(`INSERT INTO users (email, password_hash, created_at) VALUES (?, '', ?) RETURNING id`, email, db.Now()).Scan(&user); err != nil {
			t.Fatal(err)
		}
		b, err := rentals.NewStore(conn).Import(context.Background(), user, "owner@example.com", in, false)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	first := load("a@example.com", in)
	data, err := rentals.WriteSpreadsheet(first)
	if err != nil {
		t.Fatal(err)
	}
	sheets, err := xlsx.Read(data)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, s := range sheets {
		names = append(names, s.Name)
	}
	if got := strings.Join(names, " "); got != "Oct11Nov10_26 Nov11Dec10_26 Detail Payments" {
		t.Fatalf("sheets: %s", got)
	}
	dec := sheets[1].Cells
	if dec["A3"].Text != "1A (N5+P0.5)" || dec["B3"].Number != 112 || dec["C3"].Number != 106 || dec["D3"].Number != 6 || dec["E3"].Number != 450 ||
		dec["I3"].Number != 5500 || dec["U3"].Number != 200 || dec["G3"].Text != "P2000 Mar'25" || dec["G4"].Text != "Moved out" || dec["F1"].Number != 75 {
		t.Errorf("December: %+v", dec)
	}
	if dec["A12"].Text != "Suite" || dec["I12"].Number != 32703.42 || dec["K12"].Number != 1703.42 || dec["U12"].Number != 31000 {
		t.Errorf("short stays: %+v", dec)
	}
	if detail := sheets[2].Cells; detail["B1"].Text != "SR-1A" || detail["B7"].Number != 450 || detail["B9"].Text != "P2000 Mar'25" {
		t.Errorf("slips: %+v", detail)
	}

	back, err := rentals.ReadSpreadsheet(data)
	if err != nil {
		t.Fatal(err)
	}
	second := load("b@example.com", back)
	show := func(b rentals.Book) string {
		var out strings.Builder
		codes := map[int64]string{}
		for _, u := range b.Units {
			codes[u.ID] = u.Code
			fmt.Fprintln(&out, u.Code, u.Section, u.Water, u.Rent, u.Extra)
		}
		for _, m := range b.Months {
			fmt.Fprintln(&out, m.StartsOn, m.EndsOn, m.CutOffOn, m.Bills)
			for _, um := range m.Units {
				fmt.Fprintln(&out, codes[um.UnitID], um.TenancyID != nil, um.ShortStays, um.Usage, um.WaterCharge, um.RentCharge)
			}
		}
		for _, o := range b.Overdue {
			fmt.Fprintln(&out, codes[o.UnitID], o.Kind, o.Month, o.Left)
		}
		return out.String()
	}
	if a, b := show(first), show(second); a != b {
		t.Errorf("before:\n%s\nafter:\n%s", a, b)
	}
}

package xlsx

import (
	"testing"
	"time"
)

func TestWriteIsReadBack(t *testing.T) {
	day := time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC)
	first := Page{Name: "Dec '26", Widths: map[string]float64{"A": 10, "B": 0}, Freeze: 1}
	first.Set("A", 1, "Unit", Style{Bold: true, Border: true})
	first.Set("A", 2, "=1+1 <&>", Style{})
	first.Set("B", 2, 40.5, Style{Format: "0.00"})
	first.Set("AC", 2, day, Style{Format: "mmm. d"})
	first.Set("B", 3, Formula{Text: "B2*2", Value: 81.0}, Style{Red: true})
	first.Set("B", 4, Formula{Text: `A1&""`, Value: "Unit"}, Style{})
	data, err := Write([]Page{first, {Name: "dec '26"}, {Name: "a/b[c]'"}}, 1)
	if err != nil {
		t.Fatal(err)
	}
	sheets, err := Read(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(sheets) != 3 || sheets[0].Name != "Dec '26" || sheets[1].Name != "dec '26 (2)" || sheets[2].Name != "a-b-c-" {
		t.Fatalf("sheets: %+v", sheets)
	}
	c := sheets[0].Cells
	if c["A1"].Text != "Unit" || c["A2"].Text != "=1+1 <&>" || c["B2"].Number != 40.5 || !c["AC2"].Date().Equal(day) || c["B3"].Number != 81 || c["B4"].Text != "Unit" {
		t.Errorf("cells: %+v", c)
	}
}

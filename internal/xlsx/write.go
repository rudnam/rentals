package xlsx

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Page is a sheet to write.
type Page struct {
	Name   string
	Widths map[string]float64 // by column letter, in characters; 0 hides it
	Freeze int                // rows from the top that stay in view, with the first column

	cells map[int]map[int]entry // by row and column, from 1
}

type entry struct {
	value any
	style Style
}

// Style is how a cell looks.
type Style struct {
	Bold, Border, Wrap, Center, Red bool
	Format                          string // e.g. "0.00"; "" is General
}

// Formula is worked out by the spreadsheet; Value is what it comes to now.
type Formula struct {
	Text  string // without the "="
	Value any    // a string or a float64
}

// Set fills a cell with a string, a float64, a time.Time (a date), a Formula,
// or nil to only style it.
func (p *Page) Set(col string, row int, value any, style Style) {
	if p.cells == nil {
		p.cells = map[int]map[int]entry{}
	}
	if p.cells[row] == nil {
		p.cells[row] = map[int]entry{}
	}
	p.cells[row][columnNumber(col)] = entry{value, style}
}

const (
	xmlHead = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n"
	mainNS  = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`
	relNS   = `http://schemas.openxmlformats.org/officeDocument/2006/relationships`
	pkgRel  = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
)

// Write makes a workbook that opens on the page at index active.
func Write(pages []Page, active int) ([]byte, error) {
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	add := func(name, content string) error {
		w, err := z.Create(name)
		if err == nil {
			_, err = w.Write([]byte(content))
		}
		return err
	}
	styles := []Style{{}}
	var types, sheets, rels strings.Builder
	used := map[string]bool{}
	for i := range pages {
		n := i + 1
		fmt.Fprintf(&types, `<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`, n)
		fmt.Fprintf(&sheets, `<sheet name="%s" sheetId="%d" r:id="rId%d"/>`, escape(sheetName(pages[i].Name, used)), n, n)
		fmt.Fprintf(&rels, `<Relationship Id="rId%d" Type="%s/worksheet" Target="worksheets/sheet%d.xml"/>`, n, relNS, n)
		if err := add(fmt.Sprintf("xl/worksheets/sheet%d.xml", n), pages[i].xml(&styles, i == active)); err != nil {
			return nil, err
		}
	}
	for _, f := range [][2]string{
		{"[Content_Types].xml", xmlHead + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
			`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
			`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
			`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` + types.String() + `</Types>`},
		{"_rels/.rels", xmlHead + pkgRel + `<Relationship Id="rId1" Type="` + relNS + `/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
		{"xl/workbook.xml", xmlHead + `<workbook ` + mainNS + ` xmlns:r="` + relNS + `">` +
			fmt.Sprintf(`<bookViews><workbookView activeTab="%d"/></bookViews>`, active) + `<sheets>` + sheets.String() + `</sheets></workbook>`},
		{"xl/_rels/workbook.xml.rels", xmlHead + pkgRel + rels.String() + fmt.Sprintf(`<Relationship Id="rId%d" Type="%s/styles" Target="styles.xml"/></Relationships>`, len(pages)+1, relNS)},
		{"xl/styles.xml", stylesXML(styles)},
	} {
		if err := add(f[0], f[1]); err != nil {
			return nil, err
		}
	}
	if err := z.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func (p *Page) xml(styles *[]Style, active bool) string {
	var b strings.Builder
	b.WriteString(xmlHead + `<worksheet ` + mainNS + `><sheetViews><sheetView workbookViewId="0"`)
	if active {
		b.WriteString(` tabSelected="1"`)
	}
	b.WriteString(">")
	if p.Freeze > 0 {
		fmt.Fprintf(&b, `<pane xSplit="1" ySplit="%d" topLeftCell="B%d" activePane="bottomRight" state="frozen"/>`, p.Freeze, p.Freeze+1)
	}
	b.WriteString(`</sheetView></sheetViews>`)
	if len(p.Widths) > 0 {
		widths := map[int]float64{}
		for col, w := range p.Widths {
			widths[columnNumber(col)] = w
		}
		b.WriteString("<cols>")
		for _, c := range sortedKeys(widths) {
			if w := widths[c]; w > 0 {
				fmt.Fprintf(&b, `<col min="%d" max="%d" width="%g" customWidth="1"/>`, c, c, w)
			} else {
				fmt.Fprintf(&b, `<col min="%d" max="%d" width="9" hidden="1"/>`, c, c)
			}
		}
		b.WriteString("</cols>")
	}
	b.WriteString("<sheetData>")
	for _, r := range sortedKeys(p.cells) {
		fmt.Fprintf(&b, `<row r="%d">`, r)
		for _, c := range sortedKeys(p.cells[r]) {
			e := p.cells[r][c]
			style := slices.Index(*styles, e.style)
			if style < 0 {
				style = len(*styles)
				*styles = append(*styles, e.style)
			}
			formula := ""
			value := e.value
			if f, ok := value.(Formula); ok {
				formula, value = "<f>"+escape(f.Text)+"</f>", f.Value
			}
			at := fmt.Sprintf(`<c r="%s%d" s="%d"`, Column(c), r, style)
			switch v := value.(type) {
			case string:
				if formula != "" {
					fmt.Fprintf(&b, `%s t="str">%s<v>%s</v></c>`, at, formula, escape(v))
				} else {
					// Inline text is never a formula, even when it starts with "=".
					fmt.Fprintf(&b, `%s t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`, at, escape(v))
				}
			case float64:
				fmt.Fprintf(&b, `%s>%s<v>%s</v></c>`, at, formula, strconv.FormatFloat(v, 'f', -1, 64))
			case time.Time:
				fmt.Fprintf(&b, `%s><v>%g</v></c>`, at, v.Sub(time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)).Hours()/24)
			default:
				b.WriteString(at + "/>")
			}
		}
		b.WriteString("</row>")
	}
	b.WriteString("</sheetData></worksheet>")
	return b.String()
}

func stylesXML(styles []Style) string {
	formats := []string{} // numbered from 164, the first that is the file's own
	var xfs strings.Builder
	flag := func(b bool) int {
		if b {
			return 1
		}
		return 0
	}
	for _, s := range styles {
		format := 0
		if s.Format != "" {
			i := slices.Index(formats, s.Format)
			if i < 0 {
				i = len(formats)
				formats = append(formats, s.Format)
			}
			format = 164 + i
		}
		align := `vertical="center"`
		if s.Wrap {
			align += ` wrapText="1"`
		}
		if s.Center {
			align += ` horizontal="center"`
		}
		fmt.Fprintf(&xfs, `<xf numFmtId="%d" fontId="%d" fillId="0" borderId="%d" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment %s/></xf>`,
			format, flag(s.Bold)+2*flag(s.Red), flag(s.Border), align)
	}
	var numFmts strings.Builder
	for i, f := range formats {
		fmt.Fprintf(&numFmts, `<numFmt numFmtId="%d" formatCode="%s"/>`, 164+i, escape(f))
	}
	font := func(inner string) string {
		return `<font>` + inner + `<name val="Arial"/></font>`
	}
	const red = `<sz val="10"/><color rgb="FFCC0000"/>`
	side := func(name string) string { return `<` + name + ` style="thin"><color rgb="FF000000"/></` + name + `>` }
	out := xmlHead + `<styleSheet ` + mainNS + `>`
	if len(formats) > 0 {
		out += fmt.Sprintf(`<numFmts count="%d">%s</numFmts>`, len(formats), numFmts.String())
	}
	return out +
		`<fonts count="4">` + font(`<sz val="10"/>`) + font(`<b/><sz val="10"/>`) + font(red) + font(`<b/>`+red) + `</fonts>` +
		`<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
		`<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>` + side("left") + side("right") + side("top") + side("bottom") + `<diagonal/></border></borders>` +
		`<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
		fmt.Sprintf(`<cellXfs count="%d">%s</cellXfs>`, len(styles), xfs.String()) +
		`<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
}

func sortedKeys[V any](m map[int]V) []int {
	out := make([]int, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// Column is a column's letters: 1 is A, 27 is AA.
func Column(n int) string {
	s := ""
	for ; n > 0; n = (n - 1) / 26 {
		s = string(rune('A'+(n-1)%26)) + s
	}
	return s
}

func columnNumber(letters string) int {
	n := 0
	for _, r := range letters {
		n = n*26 + int(r-'A') + 1
	}
	return n
}

// sheetName is a name Excel accepts, that no sheet before has.
func sheetName(name string, used map[string]bool) string {
	name = strings.Map(func(r rune) rune {
		if strings.ContainsRune(`[]:*?/\`, r) {
			return '-'
		}
		return r
	}, name)
	cut := func(s string, n int) string {
		if r := []rune(s); len(r) > n {
			s = string(r[:n])
		}
		return strings.Trim(s, "' ")
	}
	base := cut(name, 31)
	if base == "" {
		base = "Sheet"
	}
	out := base
	for n := 2; used[strings.ToLower(out)]; n++ {
		out = fmt.Sprintf("%s (%d)", cut(base, 25), n)
	}
	used[strings.ToLower(out)] = true
	return out
}

func escape(s string) string {
	var b strings.Builder
	_ = xml.EscapeText(&b, []byte(s)) // a strings.Builder never fails
	return b.String()
}

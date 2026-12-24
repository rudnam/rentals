// Package xlsx reads the cell values of an Excel workbook (.xlsx), which is a
// zip of XML files. Formulas give the result Excel last saved.
package xlsx

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"path"
	"strconv"
	"strings"
	"time"
)

// maxPart limits each file in the zip once unpacked, so that a small upload
// can't fill the memory. maxSheets does the same for how many are read.
const (
	maxPart   = 32 << 20
	maxSheets = 200
)

var ErrFormat = errors.New("not an Excel workbook")

type Sheet struct {
	Name string
	// Cells by reference, e.g. "B12". Empty ones are left out.
	Cells map[string]Cell
}

// Cell is a number, or text when Text isn't empty. Excel keeps dates as numbers.
type Cell struct {
	Text   string
	Number float64
}

// Date is the number read as a date.
func (c Cell) Date() time.Time {
	return time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC).AddDate(0, 0, int(c.Number))
}

// Read gives the workbook's sheets in order.
func Read(data []byte) ([]Sheet, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, ErrFormat
	}
	parts := map[string]*zip.File{}
	for _, f := range z.File {
		parts[f.Name] = f
	}
	load := func(name string, into any) error {
		f := parts[name]
		if f == nil || f.UncompressedSize64 > maxPart {
			return ErrFormat
		}
		r, err := f.Open()
		if err != nil {
			return ErrFormat
		}
		defer r.Close()
		if err := xml.NewDecoder(io.LimitReader(r, maxPart)).Decode(into); err != nil {
			return ErrFormat
		}
		return nil
	}

	var book struct {
		Sheets []struct {
			Name string `xml:"name,attr"`
			Rel  string `xml:"http://schemas.openxmlformats.org/officeDocument/2006/relationships id,attr"`
		} `xml:"sheets>sheet"`
	}
	if err := load("xl/workbook.xml", &book); err != nil {
		return nil, err
	}
	var rels struct {
		List []struct {
			ID     string `xml:"Id,attr"`
			Target string `xml:"Target,attr"`
		} `xml:"Relationship"`
	}
	if err := load("xl/_rels/workbook.xml.rels", &rels); err != nil {
		return nil, err
	}
	target := map[string]string{}
	for _, r := range rels.List {
		if strings.HasPrefix(r.Target, "/") {
			target[r.ID] = strings.TrimPrefix(r.Target, "/")
		} else {
			target[r.ID] = path.Join("xl", r.Target)
		}
	}
	var shared struct {
		Items []text `xml:"si"`
	}
	if parts["xl/sharedStrings.xml"] != nil {
		if err := load("xl/sharedStrings.xml", &shared); err != nil {
			return nil, err
		}
	}
	if len(book.Sheets) > maxSheets {
		return nil, ErrFormat
	}
	var out []Sheet
	for _, s := range book.Sheets {
		var data struct {
			Cells []struct {
				Ref    string `xml:"r,attr"`
				Type   string `xml:"t,attr"`
				Value  string `xml:"v"`
				Inline text   `xml:"is"`
			} `xml:"sheetData>row>c"`
		}
		if err := load(target[s.Rel], &data); err != nil {
			return nil, err
		}
		sheet := Sheet{Name: s.Name, Cells: map[string]Cell{}}
		for _, c := range data.Cells {
			var cell Cell
			switch c.Type {
			case "s":
				if i, err := strconv.Atoi(c.Value); err == nil && i >= 0 && i < len(shared.Items) {
					cell.Text = shared.Items[i].String()
				}
			case "inlineStr":
				cell.Text = c.Inline.String()
			case "str":
				cell.Text = c.Value
			case "", "n":
				n, err := strconv.ParseFloat(c.Value, 64)
				if err != nil {
					continue
				}
				cell.Number = n
				sheet.Cells[c.Ref] = cell
				continue
			default: // true or false, and errors such as #REF!
				continue
			}
			if cell.Text = strings.TrimSpace(cell.Text); cell.Text != "" {
				sheet.Cells[c.Ref] = cell
			}
		}
		out = append(out, sheet)
	}
	return out, nil
}

// text is plain, or in runs with their own formatting.
type text struct {
	Plain string   `xml:"t"`
	Runs  []string `xml:"r>t"`
}

func (t text) String() string { return t.Plain + strings.Join(t.Runs, "") }

package demo

import (
	"context"
	"time"

	"github.com/rudnam/rentals/internal/rentals"
)

type seedUnit struct {
	code          string
	group         string
	hasWater      bool
	baseRent      float64
	parking       float64
	moveIn        string
	deposit       string
	notes         string
	prevReading   float64
	present       float64
	waterPaidDate string
	waterPaidAmt  float64
	rentPaidDate  string
	rentPaidAmt   float64
	overdues      []seedOverdue
}

type seedOverdue struct {
	kind   string
	period string
	amount float64
	note   string
}

var sampleUnits = []seedUnit{
	// Bagong Anyo 1A - 4F (Water + Rent)
	{code: "BA-1A", group: "ba-water", hasWater: true, baseRent: 7000, moveIn: "Oct 4", prevReading: 7, present: 13, waterPaidDate: "Nov 27", waterPaidAmt: 336.3, rentPaidDate: "Nov 27", rentPaidAmt: 7000},
	{code: "BA-1B", group: "ba-water", hasWater: true, baseRent: 6000, moveIn: "Oct 12", prevReading: 1245, present: 1252, waterPaidDate: "Dec 16", waterPaidAmt: 480, rentPaidDate: "Dec 15", rentPaidAmt: 6000, overdues: []seedOverdue{
		{kind: "water", period: "Nov '24", amount: 159},
		{kind: "water", period: "Feb '26", amount: 403.77},
		{kind: "water", period: "Jun '26", amount: 708.50},
		{kind: "water", period: "Jul '26", amount: 436.16},
		{kind: "water", period: "Aug '26", amount: 601},
		{kind: "water", period: "Sep '26", amount: 397},
	}},
	{code: "BA-1C", group: "ba-water", hasWater: true, baseRent: 5000, parking: 500, prevReading: 975, present: 987, waterPaidDate: "Nov 25", waterPaidAmt: 672.5, rentPaidDate: "Nov 25", rentPaidAmt: 5500, overdues: []seedOverdue{
		{kind: "water", period: "Apr '26", amount: 678.71},
		{kind: "water", period: "Jun '26", amount: 653.96},
		{kind: "water", period: "Sep '26", amount: 645},
		{kind: "rent", period: "Jul '26", amount: 5500},
	}},
	{code: "BA-1D", group: "ba-water", hasWater: true, baseRent: 6000, prevReading: 851, present: 853, waterPaidDate: "Nov 22", waterPaidAmt: 100, rentPaidDate: "Nov 22", rentPaidAmt: 6000},
	{code: "BA-1E", group: "ba-water", hasWater: true, baseRent: 5500, moveIn: "Jul 31 '23", prevReading: 1233, present: 1239, waterPaidDate: "Nov 29", waterPaidAmt: 336, rentPaidDate: "Nov 29", rentPaidAmt: 5500, overdues: []seedOverdue{
		{kind: "rent", period: "Jul '22", amount: 5500},
		{kind: "rent", period: "Apr '23", amount: 5500},
		{kind: "rent", period: "Aug '26", amount: 1000, note: "bal"},
	}},
	{code: "BA-1F", group: "ba-water", hasWater: true, baseRent: 6500, moveIn: "Aug 30", prevReading: 914, present: 920, waterPaidDate: "Dec 4", waterPaidAmt: 500, rentPaidDate: "Dec 4", rentPaidAmt: 6500, overdues: []seedOverdue{
		{kind: "water", period: "May '26", amount: 70},
		{kind: "water", period: "Jun '26", amount: 218},
		{kind: "water", period: "Oct '26", amount: 234.6},
	}},
	{code: "BA-2A", group: "ba-water", hasWater: true, baseRent: 6500, moveIn: "Jun 1", prevReading: 1986, present: 1989, waterPaidDate: "Nov 27", waterPaidAmt: 100, rentPaidDate: "Nov 27", rentPaidAmt: 6500},
	{code: "BA-2B", group: "ba-water", hasWater: true, baseRent: 6000, parking: 500, prevReading: 1308, present: 1319, waterPaidDate: "Nov 21", waterPaidAmt: 529, rentPaidDate: "Nov 20", rentPaidAmt: 6500, overdues: []seedOverdue{
		{kind: "water", period: "Apr '25", amount: 590.4},
		{kind: "water", period: "Oct '25", amount: 754.95},
		{kind: "water", period: "Sep '26", amount: 496},
	}},
	{code: "BA-2C", group: "ba-water", hasWater: true, baseRent: 7500, moveIn: "Sep 26 '22", prevReading: 988, present: 991, waterPaidDate: "Nov 29", waterPaidAmt: 192.1, rentPaidDate: "Nov 29", rentPaidAmt: 7500},
	{code: "BA-2D", group: "ba-water", hasWater: true, baseRent: 6000, parking: 500, prevReading: 1221, present: 1228, waterPaidDate: "Dec 4", waterPaidAmt: 759, rentPaidDate: "Dec 4", rentPaidAmt: 6500, overdues: []seedOverdue{
		{kind: "water", period: "Nov '26", amount: 384.34},
		{kind: "rent", period: "Mar '22", amount: 6000},
		{kind: "rent", period: "Jan '23", amount: 6000},
		{kind: "rent", period: "Jun '23", amount: 6000},
		{kind: "rent", period: "Oct '23", amount: 6000},
		{kind: "rent", period: "Nov '23", amount: 6000},
		{kind: "rent", period: "Jan '24", amount: 6000},
		{kind: "rent", period: "Aug '26", amount: 3250, note: "1/2 mo rent"},
	}},
	{code: "BA-2E", group: "ba-water", hasWater: true, baseRent: 6000, prevReading: 740, present: 744, waterPaidDate: "Nov 27", waterPaidAmt: 192, rentPaidDate: "Nov 27", rentPaidAmt: 6000, overdues: []seedOverdue{
		{kind: "rent", period: "Nov '21", amount: 6000},
		{kind: "rent", period: "Jul '22", amount: 6000},
	}},
	{code: "BA-2F", group: "ba-water", hasWater: true, baseRent: 7000, parking: 500, moveIn: "Oct 25 '25", prevReading: 1559, present: 1567, waterPaidDate: "Dec 9", waterPaidAmt: 336, rentPaidDate: "Dec 9", rentPaidAmt: 7500},
	{code: "BA-3A", group: "ba-water", hasWater: true, baseRent: 6000, moveIn: "Sep 6", prevReading: 1815, present: 1825, rentPaidDate: "Dec 14", rentPaidAmt: 6000, overdues: []seedOverdue{
		{kind: "water", period: "Aug '26", amount: 111.5, note: "bal"},
		{kind: "water", period: "Sep '26", amount: 496},
		{kind: "water", period: "Oct '26", amount: 422.28},
		{kind: "water", period: "Nov '26", amount: 576.51},
		{kind: "rent", period: "Aug '24", amount: 6000},
		{kind: "rent", period: "Nov '24", amount: 6000},
		{kind: "rent", period: "Mar '25", amount: 6000},
		{kind: "rent", period: "Jun '26", amount: 6000},
	}},
	{code: "BA-3B", group: "ba-water", hasWater: true, baseRent: 7000, parking: 500, moveIn: "Sep 20", prevReading: 989, present: 991, rentPaidDate: "Nov 25", rentPaidAmt: 7500, notes: "R&P", overdues: []seedOverdue{
		{kind: "water", period: "Sep '26", amount: 149},
		{kind: "water", period: "Oct '26", amount: 149},
		{kind: "water", period: "Nov '26", amount: 149},
		{kind: "rent", period: "Feb '23", amount: 7500},
		{kind: "rent", period: "May '23", amount: 7500},
		{kind: "rent", period: "Jan '24", amount: 7500},
	}},
	{code: "BA-3C", group: "ba-water", hasWater: true, baseRent: 7500, prevReading: 1223, present: 1225, deposit: "Dep unpaid", rentPaidDate: "Dec 5", rentPaidAmt: 15000},
	{code: "BA-3D", group: "ba-water", hasWater: true, baseRent: 6000, moveIn: "Dec 5", prevReading: 367, present: 371, waterPaidDate: "Dec 1", waterPaidAmt: 240.2, rentPaidDate: "Dec 13", rentPaidAmt: 6000},
	{code: "BA-3E", group: "ba-water", hasWater: true, baseRent: 7000, moveIn: "Aug 20 '25", notes: "Moved from 1F", prevReading: 1174, present: 1180, waterPaidDate: "Nov 13", rentPaidDate: "Dec 15", rentPaidAmt: 7000, overdues: []seedOverdue{
		{kind: "water", period: "Jun '26", amount: 327},
		{kind: "water", period: "Nov '26", amount: 242.21},
	}},
	{code: "BA-3F", group: "ba-water", hasWater: true, baseRent: 7000, parking: 500, moveIn: "Jan 27 '25", prevReading: 1142, present: 1153, waterPaidDate: "Dec 1", waterPaidAmt: 282, rentPaidDate: "Dec 1", rentPaidAmt: 7500},
	{code: "BA-4A", group: "ba-water", hasWater: true, baseRent: 6000, prevReading: 1078, present: 1080, waterPaidDate: "Dec 5", waterPaidAmt: 100, rentPaidDate: "Dec 5", rentPaidAmt: 6000},
	{code: "BA-4B", group: "ba-water", hasWater: true, baseRent: 6500, parking: 500, moveIn: "Aug 26", prevReading: 1016, present: 1020, waterPaidDate: "Aug", waterPaidAmt: 140, rentPaidDate: "Dec 4", rentPaidAmt: 4000, overdues: []seedOverdue{
		{kind: "water", period: "Nov '26", amount: 96.08},
	}},
	{code: "BA-4C", group: "ba-water", hasWater: true, baseRent: 6000, parking: 500, prevReading: 1640, present: 1647, waterPaidAmt: 470, rentPaidDate: "Nov 21", rentPaidAmt: 6500, notes: "R&PM", overdues: []seedOverdue{
		{kind: "water", period: "Aug '26", amount: 546.5},
		{kind: "water", period: "Nov '26", amount: 432.4},
		{kind: "rent", period: "Jan", amount: 6500},
		{kind: "rent", period: "Feb", amount: 6500},
		{kind: "rent", period: "Apr", amount: 6500},
		{kind: "rent", period: "Mar", amount: 6500},
		{kind: "rent", period: "May", amount: 6500},
		{kind: "rent", period: "Jun", amount: 6500},
		{kind: "rent", period: "Jul", amount: 1000, note: "1,000 bal"},
		{kind: "rent", period: "Dec", amount: 6500},
	}},
	{code: "BA-4D", group: "ba-water", hasWater: true, baseRent: 7500, parking: 500, moveIn: "Sep 13 '20", prevReading: 1042, present: 1048, waterPaidDate: "Nov 24", waterPaidAmt: 288.25, rentPaidDate: "Dec 16", rentPaidAmt: 8000},
	{code: "BA-4E", group: "ba-water", hasWater: true, baseRent: 7000, moveIn: "Jun 26 '26", prevReading: 1137, present: 1140, waterPaidDate: "Nov 29", waterPaidAmt: 240.2, rentPaidDate: "Nov 29", rentPaidAmt: 7000},
	{code: "BA-4F", group: "ba-water", hasWater: true, baseRent: 7000, moveIn: "Oct 22 '24", deposit: "Dep 6,500", prevReading: 880, present: 886, waterPaidDate: "Dec 4", waterPaidAmt: 433, rentPaidDate: "Dec 4", rentPaidAmt: 7000, overdues: []seedOverdue{
		{kind: "water", period: "Oct '25", amount: 323.55},
	}},
	{code: "Service", group: "ba-water", hasWater: true, baseRent: 0, prevReading: 1405, present: 1405, notes: "Building service meter"},

	// Bagong Anyo Direct Meter (Rent Only)
	{code: "Ba-A", group: "ba-rent", baseRent: 6000, parking: 500, rentPaidDate: "Dec 11", rentPaidAmt: 6000},
	{code: "Ba-B", group: "ba-rent", baseRent: 7000, moveIn: "Jul 7", rentPaidDate: "Dec 14", rentPaidAmt: 7000},
	{code: "Ba-C", group: "ba-rent", baseRent: 6500, parking: 500, moveIn: "Aug 8", rentPaidDate: "Dec 19", rentPaidAmt: 7000, notes: "R&P"},
	{code: "Ba-D", group: "ba-rent", baseRent: 7500, moveIn: "Aug 1", rentPaidDate: "Dec 9", rentPaidAmt: 7500},
	{code: "Ba-E", group: "ba-rent", baseRent: 6000, rentPaidDate: "Nov 24", rentPaidAmt: 6000, overdues: []seedOverdue{
		{kind: "rent", period: "Jan '25", amount: 6000},
	}},
	{code: "Ba-F", group: "ba-rent", baseRent: 7000, moveIn: "Sep 19", deposit: "Dep", rentPaidDate: "Dec 17", rentPaidAmt: 7000},

	// Lifehomes
	{code: "Lh-A", group: "lh", baseRent: 7500, rentPaidDate: "Dec 1", rentPaidAmt: 7500},
	{code: "Lh-B", group: "lh", baseRent: 7500, rentPaidDate: "Dec 15", rentPaidAmt: 7500, notes: "Nov rent", overdues: []seedOverdue{
		{kind: "rent", period: "Apr '21", amount: 7500},
	}},
	{code: "Lh-C", group: "lh", baseRent: 7500, rentPaidDate: "Nov 30", rentPaidAmt: 7500, overdues: []seedOverdue{
		{kind: "rent", period: "Mar '22", amount: 7500},
	}},

	// DMA
	{code: "Dma-A", group: "dma", baseRent: 8000, rentPaidDate: "Nov 29", rentPaidAmt: 8000, notes: "Aug", overdues: []seedOverdue{
		{kind: "rent", period: "May '22", amount: 8000},
		{kind: "rent", period: "Sep '25", amount: 8000},
		{kind: "rent", period: "Apr '26", amount: 8000},
	}},
	{code: "Dma-B", group: "dma", baseRent: 8000, overdues: []seedOverdue{
		{kind: "rent", period: "Nov '22", amount: 8000},
		{kind: "rent", period: "Oct '24", amount: 8000},
		{kind: "rent", period: "Jan '25", amount: 8000},
		{kind: "rent", period: "Dec '26", amount: 8000},
	}},
	{code: "Dma-C", group: "dma", baseRent: 14000, rentPaidDate: "Nov 21", rentPaidAmt: 14000},

	// Govs Place & Eton
	{code: "GP-T3-15C", group: "gp-eton", baseRent: 15000, moveIn: "Sep 14", deposit: "Dep 30,000", rentPaidDate: "Dec 15", rentPaidAmt: 15000},
	{code: "GP-B2-91", group: "gp-eton", baseRent: 0, moveIn: "Mar 13", deposit: "Start Dep 4,500", notes: "Governors Place Parking Basement 2 #91"},
	{code: "EPh502", group: "gp-eton", baseRent: 0, notes: "Eton Penthouse 502"},
}

// Filler seeds a new demo account with sample properties and units, in one
// month, with its readings, bills, rent payments and overdue balances.
func Filler(st *rentals.Store) func(ctx context.Context, userID int64, lang string, zone *time.Location) error {
	return func(ctx context.Context, userID int64, lang string, zone *time.Location) error {
		return st.Seed(ctx, userID, sample())
	}
}

// sample dates everything around Nov 11 - Dec 10, 2026. The water payments
// noted with the units were for the month before, so they aren't recorded.
func sample() rentals.Seed {
	seed := rentals.Seed{
		Month: rentals.MonthInput{StartsOn: "2026-11-11", EndsOn: "2026-12-10", CutOffOn: "2026-12-19"},
		Bills: []rentals.WaterBill{
			{Name: "1A", Usage: 33, Amount: 1476},
			{Name: "2A", Usage: 39, Amount: 1868},
			{Name: "3A", Usage: 30, Amount: 1281},
			{Name: "4A", Usage: 34, Amount: 1542},
		},
	}
	names := map[string]string{
		"ba-water": "Bagong Anyo 1A–4F", "ba-rent": "Bagong Anyo Ba-A–F", "lh": "Lifehomes", "dma": "DMA", "gp-eton": "Govs Place & Eton",
	}
	floors := map[byte]string{'1': "1st floor", '2': "2nd floor", '3': "3rd floor", '4': "4th floor"}
	for _, su := range sampleUnits {
		u := rentals.SeedUnit{Property: names[su.group]}
		u.Code, u.Rent, u.Extra, u.Notes, u.MovedIn, u.Deposit = su.code, su.baseRent, su.parking, su.notes, su.moveIn, su.deposit
		u.Water, u.Reading = "own", su.prevReading
		if su.parking > 0 {
			u.ExtraLabel = "Motor"
		}
		if su.hasWater {
			u.Present = &su.present
			u.Water, u.Section = "common", "Building"
			if floor, ok := floors[su.code[len(su.code)-2]]; ok {
				u.Water, u.Section = "billed", floor
			}
		}
		if su.rentPaidAmt > 0 {
			u.RentPaid = su.rentPaidAmt
			if d, err := time.Parse("Jan 2 2006", su.rentPaidDate+" 2026"); err == nil {
				u.RentPaidOn = d.Format(time.DateOnly)
			}
		}
		for _, o := range su.overdues {
			u.Overdue = append(u.Overdue, rentals.OverdueInput{Kind: o.kind, Month: o.period, Amount: o.amount, Note: o.note})
		}
		seed.Units = append(seed.Units, u)
	}
	return seed
}

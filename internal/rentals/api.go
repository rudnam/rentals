package rentals

import "time"

// The JSON types this feature sends; scripts/gen.sh turns them into TypeScript
// (web/src/gen/rentals.ts).
//
// Dates are text: YYYY-MM-DD, or free text ("Nov 27") in old records.

// Book is everything the owner keeps, and the answer to every change, so the
// page never works from stale data.
type Book struct {
	WaterProvider string     `json:"water_provider"`
	Properties    []Property `json:"properties"`
	Units         []Unit     `json:"units"`
	Tenancies     []Tenancy  `json:"tenancies"`
	// Months are oldest first. Only the last one can be changed.
	Months []Month `json:"months"`
	// Overdue holds what is still owed from earlier months.
	Overdue  []OverdueItem `json:"overdue"`
	Payments []Payment     `json:"payments"`
	// Money is the income and expenses typed in by hand. Rent and water aren't
	// in it: those are the payments and the months' bills.
	Money []MoneyItem `json:"money"`
}

type Property struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type Unit struct {
	ID         int64  `json:"id"`
	Code       string `json:"code"`
	PropertyID int64  `json:"property_id"`
	// Section is the floor or part of the building, which groups readings and slips.
	Section    string  `json:"section"`
	Water      string  `json:"water" tstype:"'own' | 'billed' | 'common'"`
	Rent       float64 `json:"rent"`
	Extra      float64 `json:"extra"`
	ExtraLabel string  `json:"extra_label"`
	Notes      string  `json:"notes"`
	// ShortStays units have no tenant and no set rent, so they never owe any.
	ShortStays bool `json:"short_stays"`
}

type Tenancy struct {
	ID       int64  `json:"id"`
	UnitID   int64  `json:"unit_id"`
	MovedIn  string `json:"moved_in"`
	MovedOut string `json:"moved_out"`
	// LeavingOn is the day they plan to leave, or empty. They stay, and pay,
	// until they are moved out.
	LeavingOn string `json:"leaving_on"`
	// Deposit is what is held: as typed in, or what was paid if that's more.
	Deposit string `json:"deposit"`
	// DepositLeft is what a new tenant has still to pay of it.
	DepositLeft float64 `json:"deposit_left"`
	// LastReading is the in-house meter's when they left.
	LastReading *float64 `json:"last_reading" tstype:"number | null,required"`
	// LastMonthID is the month they left in.
	LastMonthID *int64 `json:"last_month_id" tstype:"number | null,required"`
}

type Month struct {
	ID    int64  `json:"id"`
	Label string `json:"label"`
	// Name is what overdue items call it, e.g. "Dec '26".
	Name         string      `json:"name"`
	StartsOn     string      `json:"starts_on"`
	EndsOn       string      `json:"ends_on"`
	CutOffOn     string      `json:"cut_off_on"`
	SlipsPrinted bool        `json:"slips_printed"`
	Bills        []WaterBill `json:"bills"`
	Units        []UnitMonth `json:"units"`
	TotalBill    float64     `json:"total_bill"`
	Usage        float64     `json:"usage"`
	Rate         float64     `json:"rate"`
}

type WaterBill struct {
	Name   string  `json:"name"`
	Usage  float64 `json:"usage"`
	Amount float64 `json:"amount"`
}

// UnitMonth is a unit in one month.
type UnitMonth struct {
	UnitID int64 `json:"unit_id"`
	// TenancyID is null while the unit is vacant, and for short stays.
	TenancyID *int64 `json:"tenancy_id" tstype:"number | null,required"`
	// ShortStays months have only what was received, in RentCharge.Paid.
	ShortStays bool    `json:"short_stays"`
	Water      string  `json:"water" tstype:"'own' | 'billed' | 'common'"`
	Rent       float64 `json:"rent"`
	Extra      float64 `json:"extra"`
	Previous   float64 `json:"previous"`
	// Present is null until the meter is read.
	Present *float64 `json:"present" tstype:"number | null,required"`
	// ReplacedUsage was counted by a meter replaced this month.
	ReplacedUsage float64 `json:"replaced_usage"`
	// Usage is all the meter counted. Before is the part from before this
	// tenant moved in this month, which BilledUsage leaves out.
	Usage       float64 `json:"usage"`
	Before      float64 `json:"before"`
	BilledUsage float64 `json:"billed_usage"`
	WaterCharge Charge  `json:"water_charge"`
	RentCharge  Charge  `json:"rent_charge"`
}

// Charge is what a tenant owes for one month's rent or water.
type Charge struct {
	Due  float64 `json:"due"`
	Paid float64 `json:"paid"`
	Left float64 `json:"left"`
	// Credit is what they paid too much for earlier months.
	Credit float64 `json:"credit"`
	// PaidOn is the date of the last payment, or of the earlier one that paid
	// it ahead.
	PaidOn string `json:"paid_on"`
	// UndatedID is the overdue item to record a payment for when it was paid
	// without a record of when.
	UndatedID *int64 `json:"undated_id" tstype:"number | null,required"`
}

type OverdueItem struct {
	ID        int64   `json:"id"`
	UnitID    int64   `json:"unit_id"`
	TenancyID *int64  `json:"tenancy_id" tstype:"number | null,required"`
	Kind      string  `json:"kind" tstype:"'water' | 'rent'"`
	Month     string  `json:"month"`
	Amount    float64 `json:"amount"`
	Left      float64 `json:"left"`
	Note      string  `json:"note"`
	// DueBy is the last day to pay it, until which it isn't late: for rent,
	// the last day of its calendar month, and for water, billed after the
	// month, the next one's cut-off. Empty for older ones and what a tenant left owing.
	DueBy string `json:"due_by"`
}

type Payment struct {
	ID        int64  `json:"id"`
	UnitID    int64  `json:"unit_id"`
	MonthID   int64  `json:"month_id"`
	TenancyID *int64 `json:"tenancy_id" tstype:"number | null,required"`
	// OverdueID is set when it paid an overdue item, for OverdueMonth.
	OverdueID    *int64  `json:"overdue_id" tstype:"number | null,required"`
	OverdueMonth string  `json:"overdue_month"`
	Kind         string  `json:"kind" tstype:"'water' | 'rent' | 'deposit'"`
	Amount       float64 `json:"amount"`
	PaidOn       string  `json:"paid_on"`
	Note         string  `json:"note"`
	// PaidWith is the first of the payments received together with this one.
	PaidWith *int64 `json:"paid_with" tstype:"number | null,required"`
}

// MoneyItem is income or an expense that isn't from a unit, such as a pension
// or repairs.
type MoneyItem struct {
	ID   int64  `json:"id"`
	Kind string `json:"kind" tstype:"'income' | 'expense'"`
	// Name is where it came from or what it was for; items with the same name add up.
	Name   string  `json:"name"`
	Amount float64 `json:"amount"`
	// On is its date, and for a monthly one the first.
	On string `json:"on"`
	// Monthly ones come again every month, until LastMonth (YYYY-MM) if it isn't empty.
	Monthly   bool   `json:"monthly"`
	LastMonth string `json:"last_month"`
	Note      string `json:"note"`
}

// ImportCheck is what importing a spreadsheet would save.
type ImportCheck struct {
	From     string `json:"from"`
	To       string `json:"to"`
	Months   int    `json:"months"`
	Units    int    `json:"units"`
	Vacant   int    `json:"vacant"`
	Payments int    `json:"payments"`
	// Unpaid includes the last month's rent, and water billed before it.
	RentUnpaid  float64 `json:"rent_unpaid"`
	WaterUnpaid float64 `json:"water_unpaid"`
	// Notes are what the owner should check.
	Notes []string `json:"notes"`
}

// Changes is a part of the history of changes, the latest first.
type Changes struct {
	Changes []Change `json:"changes"`
	// More is whether there are older ones.
	More bool `json:"more"`
}

// Change is one thing an edit changed.
type Change struct {
	ID int64     `json:"id"`
	At time.Time `json:"at"`
	// By is the email address of who made it.
	By     string `json:"by"`
	What   string `json:"what" tstype:"'provider' | 'property' | 'unit' | 'tenant' | 'month' | 'bill' | 'reading' | 'debt' | 'payment' | 'import' | 'money'"`
	Action string `json:"action" tstype:"'added' | 'changed' | 'removed' | 'restored'"`
	// Unit is the unit's name then, if it's about one.
	Unit string `json:"unit"`
	// Name is a bill's, property's or month's; a payment's or debt's kind; or
	// a reading's month; or what an income or expense is called.
	Name string `json:"name"`
	// Fields are those that changed, or all of what was added or removed.
	Fields []ChangeField `json:"fields"`
}

// ChangeField is a value before and after, as text: a plain number, a date, or
// what was typed. Empty when there was none.
type ChangeField struct {
	Field string `json:"field"`
	From  string `json:"from"`
	To    string `json:"to"`
}

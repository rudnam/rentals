package rentals

import "time"

// The JSON types this feature sends; scripts/gen.sh turns them into TypeScript
// (web/src/gen/rentals.ts).

type Dashboard struct {
	Period            BillingPeriod  `json:"period"`
	Periods           []BillingPeriod `json:"periods"`
	Units             []Unit         `json:"units"`
	WaterReadings     []WaterReading `json:"water_readings"`
	TotalManilaBill   float64        `json:"total_manila_bill"`
	TotalInhouseUsage float64        `json:"total_inhouse_usage"`
	RatePerCum        float64        `json:"rate_per_cum"`
	RentPayments      []RentPayment  `json:"rent_payments"`
	OverdueItems      []OverdueItem  `json:"overdue_items"`
}

type Unit struct {
	ID            int64     `json:"id"`
	Code          string    `json:"code"`
	PropertyGroup string    `json:"property_group"`
	HasWaterMeter bool      `json:"has_water_meter"`
	BaseRent      float64   `json:"base_rent"`
	ParkingFee    float64   `json:"parking_fee"`
	MoveInDate    string    `json:"move_in_date"`
	DepositNote   string    `json:"deposit_note"`
	Notes         string    `json:"notes"`
	SortOrder     int64     `json:"sort_order"`
	CreatedAt     time.Time `json:"created_at"`
}

type BillingPeriod struct {
	ID         int64     `json:"id"`
	Label      string    `json:"label"`
	CutOffDate string    `json:"cut_off_date"`
	MW1ACum    float64   `json:"mw_1a_cum"`
	MW1AAmount float64   `json:"mw_1a_amount"`
	MW2ACum    float64   `json:"mw_2a_cum"`
	MW2AAmount float64   `json:"mw_2a_amount"`
	MW3ACum    float64   `json:"mw_3a_cum"`
	MW3AAmount float64   `json:"mw_3a_amount"`
	MW4ACum    float64   `json:"mw_4a_cum"`
	MW4AAmount float64   `json:"mw_4a_amount"`
	CreatedAt  time.Time `json:"created_at"`
}

type WaterReading struct {
	ID             int64   `json:"id"`
	PeriodID       int64   `json:"period_id"`
	UnitID         int64   `json:"unit_id"`
	PrevReading    float64 `json:"prev_reading"`
	PresentReading float64 `json:"present_reading"`
	Usage          float64 `json:"usage"`
	AmountDue      float64 `json:"amount_due"`
	PaidDate       string  `json:"paid_date"`
	PaidAmount     float64 `json:"paid_amount"`
}

type RentPayment struct {
	ID          int64     `json:"id"`
	UnitID      int64     `json:"unit_id"`
	PeriodLabel string    `json:"period_label"`
	PaidDate    string    `json:"paid_date"`
	PaidAmount  float64   `json:"paid_amount"`
	Note        string    `json:"note"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type OverdueItem struct {
	ID          int64      `json:"id"`
	UnitID      int64      `json:"unit_id"`
	Kind        string     `json:"kind"`
	PeriodLabel string     `json:"period_label"`
	Amount      float64    `json:"amount"`
	Note        string     `json:"note"`
	PaidAt      *time.Time `json:"paid_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

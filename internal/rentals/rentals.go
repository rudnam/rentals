package rentals

import (
	"context"
	"database/sql"
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/httpx"
)

// Store scopes every query by user ID, so one user can never read or change
// another user's rental data.
type Store struct{ q *Queries }

func NewStore(conn *sql.DB) *Store { return &Store{q: New(conn)} }

func toUnit(r ListUnitsRow) Unit {
	return Unit{
		ID:            r.ID,
		Code:          r.Code,
		PropertyGroup: r.PropertyGroup,
		HasWaterMeter: r.HasWaterMeter != 0,
		BaseRent:      r.BaseRent,
		ParkingFee:    r.ParkingFee,
		MoveInDate:    r.MoveInDate,
		DepositNote:   r.DepositNote,
		Notes:         r.Notes,
		SortOrder:     r.SortOrder,
		CreatedAt:     r.CreatedAt,
	}
}

func toPeriod(r ListBillingPeriodsRow) BillingPeriod {
	return BillingPeriod{
		ID:         r.ID,
		Label:      r.Label,
		CutOffDate: r.CutOffDate,
		MW1ACum:    r.Mw1aCum,
		MW1AAmount: r.Mw1aAmount,
		MW2ACum:    r.Mw2aCum,
		MW2AAmount: r.Mw2aAmount,
		MW3ACum:    r.Mw3aCum,
		MW3AAmount: r.Mw3aAmount,
		MW4ACum:    r.Mw4aCum,
		MW4AAmount: r.Mw4aAmount,
		CreatedAt:  r.CreatedAt,
	}
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func (s *Store) Dashboard(ctx context.Context, userID int64) (Dashboard, error) {
	periodsRows, err := s.q.ListBillingPeriods(ctx, userID)
	if err != nil {
		return Dashboard{}, err
	}
	var periods []BillingPeriod
	for _, r := range periodsRows {
		periods = append(periods, toPeriod(r))
	}
	if len(periods) == 0 {
		p, err := s.CreatePeriod(ctx, userID, CreatePeriodInput{
			Label:      "Current Month",
			CutOffDate: "",
		})
		if err != nil {
			return Dashboard{}, err
		}
		periods = []BillingPeriod{p}
	}

	active := periods[0]
	unitRows, err := s.q.ListUnits(ctx, userID)
	if err != nil {
		return Dashboard{}, err
	}
	units := make([]Unit, len(unitRows))
	for i, r := range unitRows {
		units[i] = toUnit(r)
	}

	readingRows, err := s.q.ListWaterReadingsByPeriod(ctx, ListWaterReadingsByPeriodParams{
		UserID:   userID,
		PeriodID: active.ID,
	})
	if err != nil {
		return Dashboard{}, err
	}

	totalBill := active.MW1AAmount + active.MW2AAmount + active.MW3AAmount + active.MW4AAmount
	var totalUsage float64
	readings := make([]WaterReading, len(readingRows))
	for i, r := range readingRows {
		usage := math.Max(0, r.PresentReading-r.PrevReading)
		totalUsage += usage
		readings[i] = WaterReading{
			ID:             r.ID,
			PeriodID:       r.PeriodID,
			UnitID:         r.UnitID,
			PrevReading:    r.PrevReading,
			PresentReading: r.PresentReading,
			Usage:          usage,
			PaidDate:       r.PaidDate,
			PaidAmount:     r.PaidAmount,
		}
	}

	var rate float64
	if totalUsage > 0 {
		rate = totalBill / totalUsage
	}
	for i := range readings {
		readings[i].AmountDue = round2(readings[i].Usage * rate)
	}

	payRows, err := s.q.ListRentPayments(ctx, userID)
	if err != nil {
		return Dashboard{}, err
	}
	payments := make([]RentPayment, len(payRows))
	for i, r := range payRows {
		payments[i] = RentPayment{
			ID:          r.ID,
			UnitID:      r.UnitID,
			PeriodLabel: r.PeriodLabel,
			PaidDate:    r.PaidDate,
			PaidAmount:  r.PaidAmount,
			Note:        r.Note,
			UpdatedAt:   r.UpdatedAt,
		}
	}

	odRows, err := s.q.ListUnpaidOverdueItems(ctx, userID)
	if err != nil {
		return Dashboard{}, err
	}
	overdues := make([]OverdueItem, len(odRows))
	for i, r := range odRows {
		var paidAt *timePtr
		_ = paidAt
		var pt *timeAlias
		_ = pt
		item := OverdueItem{
			ID:          r.ID,
			UnitID:      r.UnitID,
			Kind:        r.Kind,
			PeriodLabel: r.PeriodLabel,
			Amount:      r.Amount,
			Note:        r.Note,
			CreatedAt:   r.CreatedAt,
		}
		if r.PaidAt.Valid {
			t := r.PaidAt.Time
			item.PaidAt = &t
		}
		overdues[i] = item
	}

	return Dashboard{
		Period:            active,
		Periods:           periods,
		Units:             units,
		WaterReadings:     readings,
		TotalManilaBill:   round2(totalBill),
		TotalInhouseUsage: totalUsage,
		RatePerCum:        round2(rate),
		RentPayments:      payments,
		OverdueItems:      overdues,
	}, nil
}

type timePtr = int
type timeAlias = int

type CreateUnitInput struct {
	Code          string  `json:"code"`
	PropertyGroup string  `json:"property_group"`
	HasWaterMeter bool    `json:"has_water_meter"`
	BaseRent      float64 `json:"base_rent"`
	ParkingFee    float64 `json:"parking_fee"`
	MoveInDate    string  `json:"move_in_date"`
	DepositNote   string  `json:"deposit_note"`
	Notes         string  `json:"notes"`
	SortOrder     int64   `json:"sort_order"`
}

func (s *Store) CreateUnit(ctx context.Context, userID int64, in CreateUnitInput) (Unit, error) {
	now := db.Now()
	var hasMeter int64
	if in.HasWaterMeter {
		hasMeter = 1
	}
	id, err := s.q.CreateUnit(ctx, CreateUnitParams{
		UserID:        userID,
		Code:          in.Code,
		PropertyGroup: in.PropertyGroup,
		HasWaterMeter: hasMeter,
		BaseRent:      in.BaseRent,
		ParkingFee:    in.ParkingFee,
		MoveInDate:    in.MoveInDate,
		DepositNote:   in.DepositNote,
		Notes:         in.Notes,
		SortOrder:     in.SortOrder,
		CreatedAt:     now,
	})
	if err != nil {
		return Unit{}, err
	}

	// If there is an active billing period and this unit has a water meter, create a reading row.
	if in.HasWaterMeter {
		periods, err := s.q.ListBillingPeriods(ctx, userID)
		if err == nil && len(periods) > 0 {
			_, _ = s.q.CreateWaterReading(ctx, CreateWaterReadingParams{
				UserID:   userID,
				PeriodID: periods[0].ID,
				UnitID:   id,
			})
		}
	}

	return Unit{
		ID:            id,
		Code:          in.Code,
		PropertyGroup: in.PropertyGroup,
		HasWaterMeter: in.HasWaterMeter,
		BaseRent:      in.BaseRent,
		ParkingFee:    in.ParkingFee,
		MoveInDate:    in.MoveInDate,
		DepositNote:   in.DepositNote,
		Notes:         in.Notes,
		SortOrder:     in.SortOrder,
		CreatedAt:     now,
	}, nil
}

func (s *Store) UpdateUnit(ctx context.Context, userID, id int64, in CreateUnitInput) error {
	var hasMeter int64
	if in.HasWaterMeter {
		hasMeter = 1
	}
	n, err := s.q.UpdateUnit(ctx, UpdateUnitParams{
		ID:            id,
		UserID:        userID,
		Code:          in.Code,
		PropertyGroup: in.PropertyGroup,
		HasWaterMeter: hasMeter,
		BaseRent:      in.BaseRent,
		ParkingFee:    in.ParkingFee,
		MoveInDate:    in.MoveInDate,
		DepositNote:   in.DepositNote,
		Notes:         in.Notes,
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return db.ErrNotFound
	}
	return nil
}

type CreatePeriodInput struct {
	Label      string  `json:"label"`
	CutOffDate string  `json:"cut_off_date"`
	MW1ACum    float64 `json:"mw_1a_cum"`
	MW1AAmount float64 `json:"mw_1a_amount"`
	MW2ACum    float64 `json:"mw_2a_cum"`
	MW2AAmount float64 `json:"mw_2a_amount"`
	MW3ACum    float64 `json:"mw_3a_cum"`
	MW3AAmount float64 `json:"mw_3a_amount"`
	MW4ACum    float64 `json:"mw_4a_cum"`
	MW4AAmount float64 `json:"mw_4a_amount"`
}

func (s *Store) CreatePeriod(ctx context.Context, userID int64, in CreatePeriodInput) (BillingPeriod, error) {
	prevPeriods, err := s.q.ListBillingPeriods(ctx, userID)
	if err != nil {
		return BillingPeriod{}, err
	}
	prevReadingsByUnit := map[int64]float64{}
	if len(prevPeriods) > 0 {
		oldReadings, err := s.q.ListWaterReadingsByPeriod(ctx, ListWaterReadingsByPeriodParams{
			UserID:   userID,
			PeriodID: prevPeriods[0].ID,
		})
		if err == nil {
			for _, r := range oldReadings {
				prevReadingsByUnit[r.UnitID] = r.PresentReading
			}
		}
	}

	now := db.Now()
	id, err := s.q.CreateBillingPeriod(ctx, CreateBillingPeriodParams{
		UserID:     userID,
		Label:      in.Label,
		CutOffDate: in.CutOffDate,
		Mw1aCum:    in.MW1ACum,
		Mw1aAmount: in.MW1AAmount,
		Mw2aCum:    in.MW2ACum,
		Mw2aAmount: in.MW2AAmount,
		Mw3aCum:    in.MW3ACum,
		Mw3aAmount: in.MW3AAmount,
		Mw4aCum:    in.MW4ACum,
		Mw4aAmount: in.MW4AAmount,
		CreatedAt:  now,
	})
	if err != nil {
		return BillingPeriod{}, err
	}

	units, err := s.q.ListUnits(ctx, userID)
	if err != nil {
		return BillingPeriod{}, err
	}
	for _, u := range units {
		if u.HasWaterMeter != 0 {
			prev := prevReadingsByUnit[u.ID]
			if _, err := s.q.CreateWaterReading(ctx, CreateWaterReadingParams{
				UserID:         userID,
				PeriodID:       id,
				UnitID:         u.ID,
				PrevReading:    prev,
				PresentReading: prev,
			}); err != nil {
				return BillingPeriod{}, err
			}
		}
	}

	return BillingPeriod{
		ID:         id,
		Label:      in.Label,
		CutOffDate: in.CutOffDate,
		MW1ACum:    in.MW1ACum,
		MW1AAmount: in.MW1AAmount,
		MW2ACum:    in.MW2ACum,
		MW2AAmount: in.MW2AAmount,
		MW3ACum:    in.MW3ACum,
		MW3AAmount: in.MW3AAmount,
		MW4ACum:    in.MW4ACum,
		MW4AAmount: in.MW4AAmount,
		CreatedAt:  now,
	}, nil
}

func (s *Store) UpdatePeriod(ctx context.Context, userID, id int64, in CreatePeriodInput) error {
	n, err := s.q.UpdateBillingPeriod(ctx, UpdateBillingPeriodParams{
		ID:         id,
		UserID:     userID,
		Label:      in.Label,
		CutOffDate: in.CutOffDate,
		Mw1aCum:    in.MW1ACum,
		Mw1aAmount: in.MW1AAmount,
		Mw2aCum:    in.MW2ACum,
		Mw2aAmount: in.MW2AAmount,
		Mw3aCum:    in.MW3ACum,
		Mw3aAmount: in.MW3AAmount,
		Mw4aCum:    in.MW4ACum,
		Mw4aAmount: in.MW4AAmount,
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return db.ErrNotFound
	}
	return nil
}

type CreateWaterReadingInput struct {
	PeriodID       int64   `json:"period_id"`
	UnitID         int64   `json:"unit_id"`
	PrevReading    float64 `json:"prev_reading"`
	PresentReading float64 `json:"present_reading"`
	PaidDate       string  `json:"paid_date"`
	PaidAmount     float64 `json:"paid_amount"`
}

func (s *Store) CreateWaterReading(ctx context.Context, userID int64, in CreateWaterReadingInput) (int64, error) {
	return s.q.CreateWaterReading(ctx, CreateWaterReadingParams{
		UserID:         userID,
		PeriodID:       in.PeriodID,
		UnitID:         in.UnitID,
		PrevReading:    in.PrevReading,
		PresentReading: in.PresentReading,
		PaidDate:       in.PaidDate,
		PaidAmount:     in.PaidAmount,
	})
}

type UpdateWaterReadingInput struct {
	PrevReading    float64 `json:"prev_reading"`
	PresentReading float64 `json:"present_reading"`
	PaidDate       string  `json:"paid_date"`
	PaidAmount     float64 `json:"paid_amount"`
}

func (s *Store) UpdateWaterReading(ctx context.Context, userID, id int64, in UpdateWaterReadingInput) error {
	n, err := s.q.UpdateWaterReading(ctx, UpdateWaterReadingParams{
		ID:             id,
		UserID:         userID,
		PrevReading:    in.PrevReading,
		PresentReading: in.PresentReading,
		PaidDate:       in.PaidDate,
		PaidAmount:     in.PaidAmount,
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return db.ErrNotFound
	}
	return nil
}

type CreateRentPaymentInput struct {
	UnitID      int64   `json:"unit_id"`
	PeriodLabel string  `json:"period_label"`
	PaidDate    string  `json:"paid_date"`
	PaidAmount  float64 `json:"paid_amount"`
	Note        string  `json:"note"`
}

func (s *Store) CreateRentPayment(ctx context.Context, userID int64, in CreateRentPaymentInput) (RentPayment, error) {
	count, err := s.q.UnitBelongsToUser(ctx, UnitBelongsToUserParams{ID: in.UnitID, UserID: userID})
	if err != nil {
		return RentPayment{}, err
	}
	if count == 0 {
		return RentPayment{}, db.ErrNotFound
	}
	now := db.Now()
	id, err := s.q.CreateRentPayment(ctx, CreateRentPaymentParams{
		UserID:      userID,
		UnitID:      in.UnitID,
		PeriodLabel: in.PeriodLabel,
		PaidDate:    in.PaidDate,
		PaidAmount:  in.PaidAmount,
		Note:        in.Note,
		UpdatedAt:   now,
	})
	if err != nil {
		return RentPayment{}, err
	}
	return RentPayment{
		ID:          id,
		UnitID:      in.UnitID,
		PeriodLabel: in.PeriodLabel,
		PaidDate:    in.PaidDate,
		PaidAmount:  in.PaidAmount,
		Note:        in.Note,
		UpdatedAt:   now,
	}, nil
}

type CreateOverdueInput struct {
	UnitID      int64   `json:"unit_id"`
	Kind        string  `json:"kind"`
	PeriodLabel string  `json:"period_label"`
	Amount      float64 `json:"amount"`
	Note        string  `json:"note"`
}

func (s *Store) CreateOverdue(ctx context.Context, userID int64, in CreateOverdueInput) (OverdueItem, error) {
	count, err := s.q.UnitBelongsToUser(ctx, UnitBelongsToUserParams{ID: in.UnitID, UserID: userID})
	if err != nil {
		return OverdueItem{}, err
	}
	if count == 0 {
		return OverdueItem{}, db.ErrNotFound
	}
	now := db.Now()
	id, err := s.q.CreateOverdueItem(ctx, CreateOverdueItemParams{
		UserID:      userID,
		UnitID:      in.UnitID,
		Kind:        in.Kind,
		PeriodLabel: in.PeriodLabel,
		Amount:      in.Amount,
		Note:        in.Note,
		CreatedAt:   now,
	})
	if err != nil {
		return OverdueItem{}, err
	}
	return OverdueItem{
		ID:          id,
		UnitID:      in.UnitID,
		Kind:        in.Kind,
		PeriodLabel: in.PeriodLabel,
		Amount:      in.Amount,
		Note:        in.Note,
		CreatedAt:   now,
	}, nil
}

func (s *Store) MarkOverduePaid(ctx context.Context, userID, id int64) error {
	n, err := s.q.MarkOverduePaid(ctx, MarkOverduePaidParams{
		ID:     id,
		UserID: userID,
		PaidAt: sql.NullTime{Time: db.Now(), Valid: true},
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return db.ErrNotFound
	}
	return nil
}

func (s *Store) MarkOverdueUnpaid(ctx context.Context, userID, id int64) error {
	n, err := s.q.MarkOverdueUnpaid(ctx, MarkOverdueUnpaidParams{
		ID:     id,
		UserID: userID,
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return db.ErrNotFound
	}
	return nil
}

// ---------- HTTP ----------

type Handler struct{ store *Store }

func NewHandler(st *Store) *Handler { return &Handler{store: st} }

func (h *Handler) Register(mux *http.ServeMux, requireUser func(http.Handler) http.Handler) {
	mux.Handle("GET /api/rentals/dashboard", requireUser(httpx.HandlerFunc(h.dashboard)))
	mux.Handle("POST /api/rentals/periods", requireUser(httpx.HandlerFunc(h.createPeriod)))
	mux.Handle("PUT /api/rentals/periods/{id}", requireUser(httpx.HandlerFunc(h.updatePeriod)))
	mux.Handle("PUT /api/rentals/readings/{id}", requireUser(httpx.HandlerFunc(h.updateReading)))
	mux.Handle("POST /api/rentals/units", requireUser(httpx.HandlerFunc(h.createUnit)))
	mux.Handle("PUT /api/rentals/units/{id}", requireUser(httpx.HandlerFunc(h.updateUnit)))
	mux.Handle("POST /api/rentals/rent-payments", requireUser(httpx.HandlerFunc(h.createRentPayment)))
	mux.Handle("POST /api/rentals/overdue", requireUser(httpx.HandlerFunc(h.createOverdue)))
	mux.Handle("POST /api/rentals/overdue/{id}/pay", requireUser(httpx.HandlerFunc(h.payOverdue)))
	mux.Handle("POST /api/rentals/overdue/{id}/unpay", requireUser(httpx.HandlerFunc(h.unpayOverdue)))
}

func parseID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, httpx.Errorf(http.StatusNotFound, "not found")
	}
	return id, nil
}

func (h *Handler) dashboard(w http.ResponseWriter, r *http.Request) error {
	d, err := h.store.Dashboard(r.Context(), account.UserFrom(r).ID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, d)
	return nil
}

func (h *Handler) createPeriod(w http.ResponseWriter, r *http.Request) error {
	var in CreatePeriodInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	in.Label = strings.TrimSpace(in.Label)
	if in.Label == "" {
		return httpx.Errorf(http.StatusBadRequest, "period label is required")
	}
	p, err := h.store.CreatePeriod(r.Context(), account.UserFrom(r).ID, in)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, p)
	return nil
}

func (h *Handler) updatePeriod(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	var in CreatePeriodInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	in.Label = strings.TrimSpace(in.Label)
	if in.Label == "" {
		return httpx.Errorf(http.StatusBadRequest, "period label is required")
	}
	err = h.store.UpdatePeriod(r.Context(), account.UserFrom(r).ID, id, in)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "billing period not found")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (h *Handler) updateReading(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	var in UpdateWaterReadingInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	if in.PrevReading < 0 || in.PresentReading < 0 {
		return httpx.Errorf(http.StatusBadRequest, "meter readings cannot be negative")
	}
	err = h.store.UpdateWaterReading(r.Context(), account.UserFrom(r).ID, id, in)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "reading not found")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (h *Handler) createUnit(w http.ResponseWriter, r *http.Request) error {
	var in CreateUnitInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	in.Code = strings.TrimSpace(in.Code)
	if in.Code == "" {
		return httpx.Errorf(http.StatusBadRequest, "unit code is required")
	}
	if in.PropertyGroup == "" {
		in.PropertyGroup = "ba-rent"
	}
	u, err := h.store.CreateUnit(r.Context(), account.UserFrom(r).ID, in)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, u)
	return nil
}

func (h *Handler) updateUnit(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	var in CreateUnitInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	in.Code = strings.TrimSpace(in.Code)
	if in.Code == "" {
		return httpx.Errorf(http.StatusBadRequest, "unit code is required")
	}
	err = h.store.UpdateUnit(r.Context(), account.UserFrom(r).ID, id, in)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "unit not found")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (h *Handler) createRentPayment(w http.ResponseWriter, r *http.Request) error {
	var in CreateRentPaymentInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	if in.UnitID <= 0 {
		return httpx.Errorf(http.StatusBadRequest, "unit_id is required")
	}
	p, err := h.store.CreateRentPayment(r.Context(), account.UserFrom(r).ID, in)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "unit not found")
	}
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, p)
	return nil
}

func (h *Handler) createOverdue(w http.ResponseWriter, r *http.Request) error {
	var in CreateOverdueInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	if in.UnitID <= 0 {
		return httpx.Errorf(http.StatusBadRequest, "unit_id is required")
	}
	if in.Kind != "water" && in.Kind != "rent" {
		return httpx.Errorf(http.StatusBadRequest, "kind must be water or rent")
	}
	in.PeriodLabel = strings.TrimSpace(in.PeriodLabel)
	if in.PeriodLabel == "" {
		return httpx.Errorf(http.StatusBadRequest, "period_label is required")
	}
	item, err := h.store.CreateOverdue(r.Context(), account.UserFrom(r).ID, in)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "unit not found")
	}
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, item)
	return nil
}

func (h *Handler) payOverdue(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	err = h.store.MarkOverduePaid(r.Context(), account.UserFrom(r).ID, id)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "overdue item not found")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (h *Handler) unpayOverdue(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	err = h.store.MarkOverdueUnpaid(r.Context(), account.UserFrom(r).ID, id)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "overdue item not found")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

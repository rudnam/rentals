package rentals

import (
	"errors"
	"io"
	"net/http"
	"strconv"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/httpx"
)

type Handler struct{ store *Store }

func NewHandler(st *Store) *Handler { return &Handler{store: st} }

// Register adds the routes. Every one but the export and the changes answers with the whole book.
func (h *Handler) Register(mux *http.ServeMux, requireUser func(http.Handler) http.Handler) {
	handle := func(pattern string, fn httpx.HandlerFunc) { mux.Handle(pattern, requireUser(fn)) }
	handle("GET /api/rentals/book", h.book)
	handle("GET /api/rentals/changes", h.changes)
	handle("POST /api/rentals/import", h.importSheet)
	handle("GET /api/rentals/export", h.exportSheet)
	handle("PUT /api/rentals/settings", write(h, editSettings))
	handle("POST /api/rentals/properties", write(h, addProperty))
	handle("PUT /api/rentals/properties/{id}", write(h, editProperty))
	handle("DELETE /api/rentals/properties/{id}", write(h, removeProperty))
	handle("POST /api/rentals/units", write(h, addUnit))
	handle("PUT /api/rentals/units/{id}", write(h, editUnit))
	handle("DELETE /api/rentals/units/{id}", write(h, removeUnit))
	handle("POST /api/rentals/units/{id}/restore", write(h, restoreUnit))
	handle("PUT /api/rentals/units/{id}/reading", write(h, enterReading))
	handle("POST /api/rentals/units/{id}/move-out", write(h, moveOut))
	handle("POST /api/rentals/units/{id}/move-in", write(h, moveIn))
	handle("POST /api/rentals/units/{id}/undo-move", write(h, undoMove))
	handle("POST /api/rentals/months", write(h, startMonth))
	handle("PUT /api/rentals/months/{id}", write(h, editMonth))
	handle("DELETE /api/rentals/months/{id}", write(h, removeMonth))
	handle("PUT /api/rentals/months/{id}/bills", write(h, setBills))
	handle("POST /api/rentals/months/{id}/slips-printed", write(h, slipsPrinted))
	handle("POST /api/rentals/payments", write(h, recordPayment))
	handle("PUT /api/rentals/payments/{id}", write(h, editPayment))
	handle("DELETE /api/rentals/payments/{id}", write(h, removePayment))
	handle("POST /api/rentals/overdue", write(h, addOverdue))
	handle("PUT /api/rentals/overdue/{id}", write(h, editOverdue))
	handle("DELETE /api/rentals/overdue/{id}", write(h, removeOverdue))
	handle("POST /api/rentals/money", write(h, addMoney))
	handle("PUT /api/rentals/money/{id}", write(h, editMoney))
	handle("DELETE /api/rentals/money/{id}", write(h, removeMoney))
}

func (h *Handler) book(w http.ResponseWriter, r *http.Request) error {
	b, err := h.store.Book(r.Context(), account.UserFrom(r).ID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, b)
	return nil
}

// changes lists the history: ?before=<id> for older ones, and ?unit= for units
// whose name has that text.
func (h *Handler) changes(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	list, err := h.store.Changes(r.Context(), account.UserFrom(r).ID, before, q.Get("unit"))
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, list)
	return nil
}

// maxSheet is the size limit for an imported spreadsheet.
const maxSheet = 10 << 20

// importSheet fills an empty account from a spreadsheet, the request's body.
// With ?check=1 it saves nothing and says what it would.
func (h *Handler) importSheet(w http.ResponseWriter, r *http.Request) error {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSheet))
	if err != nil {
		var big *http.MaxBytesError
		if errors.As(err, &big) {
			return httpx.Errorf(http.StatusRequestEntityTooLarge, "This file is too big. The limit is 10 MB.")
		}
		return httpx.Errorf(http.StatusBadRequest, "The file didn't arrive whole. Try again.")
	}
	in, err := ReadSpreadsheet(data)
	if err != nil {
		return err
	}
	check := r.URL.Query().Get("check") == "1"
	b, err := h.store.Import(r.Context(), account.UserFrom(r).ID, account.SignedIn(r).Email, in, check)
	if err != nil {
		return err
	}
	if !check {
		httpx.WriteJSON(w, http.StatusOK, b)
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, checked(b, in.Notes))
	return nil
}

func checked(b Book, notes []string) ImportCheck {
	last := b.Months[len(b.Months)-1]
	out := ImportCheck{From: b.Months[0].Name, To: last.Name, Months: len(b.Months), Units: len(b.Units), Payments: len(b.Payments), Notes: notes}
	if notes == nil {
		out.Notes = []string{}
	}
	for _, um := range last.Units {
		if um.TenancyID == nil && !um.ShortStays {
			out.Vacant++
		}
		out.RentUnpaid += um.RentCharge.Left
	}
	for _, o := range b.Overdue {
		if o.Kind == kindRent {
			out.RentUnpaid += o.Left
		} else {
			out.WaterUnpaid += o.Left
		}
	}
	out.RentUnpaid, out.WaterUnpaid = round2(out.RentUnpaid), round2(out.WaterUnpaid)
	return out
}

// none is the input of a change that needs no body.
type none struct{}

// write is the handler for one kind of change. id is 0 on routes without one.
func write[T any](h *Handler, fn func(c *change, id int64, in T) error) httpx.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		var id int64
		if s := r.PathValue("id"); s != "" {
			var err error
			if id, err = strconv.ParseInt(s, 10, 64); err != nil || id <= 0 {
				return httpx.Errorf(http.StatusNotFound, "not found")
			}
		}
		var in T
		if _, empty := any(in).(none); !empty {
			if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
				return err
			}
		}
		key := r.Header.Get("Idempotency-Key")
		if len(key) > 128 {
			return httpx.Errorf(http.StatusBadRequest, "Idempotency-Key is too long.")
		}
		b, err := h.store.ChangeIdempotent(r.Context(), account.UserFrom(r).ID, account.SignedIn(r).Email, key, func(c *change) error { return fn(c, id, in) })
		if err != nil {
			return err
		}
		httpx.WriteJSON(w, http.StatusOK, b)
		return nil
	}
}

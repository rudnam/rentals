package rentals

import (
	"net/http"
	"strconv"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/httpx"
)

type Handler struct{ store *Store }

func NewHandler(st *Store) *Handler { return &Handler{store: st} }

// Register adds the routes. Every one answers with the whole book.
func (h *Handler) Register(mux *http.ServeMux, requireUser func(http.Handler) http.Handler) {
	handle := func(pattern string, fn httpx.HandlerFunc) { mux.Handle(pattern, requireUser(fn)) }
	handle("GET /api/rentals/book", h.book)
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
}

func (h *Handler) book(w http.ResponseWriter, r *http.Request) error {
	b, err := h.store.Book(r.Context(), account.UserFrom(r).ID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, b)
	return nil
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
		b, err := h.store.Change(r.Context(), account.UserFrom(r).ID, func(c *change) error { return fn(c, id, in) })
		if err != nil {
			return err
		}
		httpx.WriteJSON(w, http.StatusOK, b)
		return nil
	}
}

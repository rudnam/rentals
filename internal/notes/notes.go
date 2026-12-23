// Package notes is the example feature: each user keeps a list of notes. It
// shows the shape of a feature end to end (migration, store, handler, tests,
// web page, browser test). Copy it for your first real feature, then delete
// it; README.md lists every file it touches.
package notes

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/rudnam/rentals/internal/account"
	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/httpx"
)

const maxBodyLen = 10_000

// ---------- Store ----------

// Store scopes every query by user ID, so one user can never read or change
// another user's notes. The SQL is in queries.sql; sqlc generates its Go
// (queries.sql.go).
type Store struct{ q *Queries }

func NewStore(conn *sql.DB) *Store { return &Store{q: New(conn)} }

// List returns the user's notes, newest first.
func (s *Store) List(ctx context.Context, userID int64) ([]Note, error) {
	rows, err := s.q.ListNotes(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]Note, len(rows))
	for i, r := range rows {
		out[i] = Note{ID: r.ID, Body: r.Body, CreatedAt: r.CreatedAt}
	}
	return out, nil
}

func (s *Store) Create(ctx context.Context, userID int64, body string) (Note, error) {
	n := Note{Body: body, CreatedAt: db.Now()}
	id, err := s.q.CreateNote(ctx, CreateNoteParams{UserID: userID, Body: body, CreatedAt: n.CreatedAt})
	n.ID = id
	return n, err
}

// Delete removes a note. It returns db.ErrNotFound if the user has no such note.
func (s *Store) Delete(ctx context.Context, userID, id int64) error {
	n, err := s.q.DeleteNote(ctx, DeleteNoteParams{ID: id, UserID: userID})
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

// Register adds the routes; requireUser guards the ones that need a session.
func (h *Handler) Register(mux *http.ServeMux, requireUser func(http.Handler) http.Handler) {
	mux.Handle("GET /api/notes", requireUser(httpx.HandlerFunc(h.list)))
	mux.Handle("POST /api/notes", requireUser(httpx.HandlerFunc(h.create)))
	mux.Handle("DELETE /api/notes/{id}", requireUser(httpx.HandlerFunc(h.delete)))
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	notes, err := h.store.List(r.Context(), account.UserFrom(r).ID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, notes)
	return nil
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Body string `json:"body"`
	}
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	body := strings.TrimSpace(in.Body)
	if body == "" || utf8.RuneCountInString(body) > maxBodyLen {
		return httpx.Errorf(http.StatusBadRequest, "a note must be 1 to %d characters", maxBodyLen)
	}
	n, err := h.store.Create(r.Context(), account.UserFrom(r).ID, body)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, n)
	return nil
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) error {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return httpx.Errorf(http.StatusNotFound, "no such note")
	}
	err = h.store.Delete(r.Context(), account.UserFrom(r).ID, id)
	if errors.Is(err, db.ErrNotFound) {
		return httpx.Errorf(http.StatusNotFound, "no such note")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

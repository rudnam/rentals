package account

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/rudnam/rentals/internal/db"
	"github.com/rudnam/rentals/internal/httpx"
)

// Someone who keeps records can let another person open them, by email
// address, and take that back. The helper signs in to their own account; they
// can't touch the owner's password, sign-in or list of helpers.

// accountHeader names the owner whose records a helper's request is about.
const accountHeader = "X-Account"

const maxHelpers = 10

// RequireOwner is RequireUser for an owner's records: with X-Account (or, on a
// GET, ?account=), UserFrom is the owner, once they've let the signed-in user in.
func (h *Handler) RequireOwner(next http.Handler) http.Handler {
	return h.RequireUser(httpx.HandlerFunc(func(w http.ResponseWriter, r *http.Request) error {
		raw := r.Header.Get(accountHeader)
		if raw == "" && r.Method == http.MethodGet {
			raw = r.URL.Query().Get("account") // a link to a download can't send a header
		}
		if raw == "" {
			next.ServeHTTP(w, r)
			return nil
		}
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			return errNoAccess()
		}
		owner, err := h.store.helpedOwner(r.Context(), UserFrom(r), id)
		if errors.Is(err, db.ErrNotFound) {
			return errNoAccess()
		}
		if err != nil {
			return err
		}
		ctx := context.WithValue(r.Context(), signedInKey{}, UserFrom(r))
		next.ServeHTTP(w, r.WithContext(context.WithValue(ctx, ctxKey{}, owner)))
		return nil
	}))
}

type signedInKey struct{}

// SignedIn is who made the request: UserFrom, or the helper when that is the
// owner they help.
func SignedIn(r *http.Request) User {
	if u, ok := r.Context().Value(signedInKey{}).(User); ok {
		return u
	}
	return UserFrom(r)
}

func errNoAccess() error {
	return httpx.Errorf(http.StatusForbidden, "You can no longer open this account.")
}

func (h *Handler) access(w http.ResponseWriter, r *http.Request) error {
	return h.writeAccess(w, r)
}

type helperInput struct {
	Email string `json:"email"`
}

func (h *Handler) addHelper(w http.ResponseWriter, r *http.Request) error {
	u := UserFrom(r)
	var in helperInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	email, err := normalizeEmail(in.Email)
	if err != nil {
		return err
	}
	if email == u.Email {
		return httpx.Errorf(http.StatusBadRequest, "That's your own email address.")
	}
	if err := h.store.addHelper(r.Context(), u.ID, email); err != nil {
		return err
	}
	return h.writeAccess(w, r)
}

func (h *Handler) removeHelper(w http.ResponseWriter, r *http.Request) error {
	var in helperInput
	if err := httpx.ReadJSON(w, r, httpx.MaxBody, &in); err != nil {
		return err
	}
	if err := h.store.q.RemoveHelper(r.Context(), RemoveHelperParams{OwnerID: UserFrom(r).ID, Email: in.Email}); err != nil {
		return err
	}
	return h.writeAccess(w, r)
}

func (h *Handler) writeAccess(w http.ResponseWriter, r *http.Request) error {
	a, err := h.store.access(r.Context(), UserFrom(r))
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, a)
	return nil
}

func (s *Store) access(ctx context.Context, u User) (Access, error) {
	helpers, err := s.q.ListHelpers(ctx, u.ID)
	if err != nil {
		return Access{}, err
	}
	a := Access{Helpers: helpers, Owners: []Owner{}}
	// Until the address is confirmed, anyone could have signed up with it.
	if !u.EmailVerified {
		return a, nil
	}
	owners, err := s.q.ListOwners(ctx, u.Email)
	for _, o := range owners {
		a.Owners = append(a.Owners, Owner{ID: o.ID, Email: o.Email})
	}
	return a, err
}

func (s *Store) addHelper(ctx context.Context, ownerID int64, email string) error {
	return s.inTx(ctx, func(q *Queries) error {
		n, err := q.CountHelpers(ctx, ownerID)
		if err != nil {
			return err
		}
		if n >= maxHelpers {
			return httpx.Errorf(http.StatusBadRequest, "You can let in %d people at most. Remove one first.", maxHelpers)
		}
		return q.AddHelper(ctx, AddHelperParams{OwnerID: ownerID, Email: email, Now: db.Now()})
	})
}

// helpedOwner is the account with this ID, if it lets u open its records.
func (s *Store) helpedOwner(ctx context.Context, u User, ownerID int64) (User, error) {
	if !u.EmailVerified {
		return User{}, db.ErrNotFound
	}
	o, err := s.q.HelpedOwner(ctx, HelpedOwnerParams{Email: u.Email, OwnerID: ownerID})
	return User{ID: o.ID, Email: o.Email}, notFound(err)
}

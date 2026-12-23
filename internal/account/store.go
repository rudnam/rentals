package account

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/rudnam/rentals/internal/db"
)

var errEmailTaken = errors.New("email already registered")

// User is the signed-in user, as handlers see it.
type User struct {
	ID            int64
	Email         string
	EmailVerified bool
	HasPassword   bool // false for people who only sign in with Google
	Demo          bool // a throwaway demo account (demo.go)
}

// Store holds the account SQL. The queries themselves are in queries.sql;
// sqlc generates their Go (queries.sql.go).
type Store struct {
	db *sql.DB
	q  *Queries
}

func NewStore(conn *sql.DB) *Store { return &Store{db: conn, q: New(conn)} }

// inTx runs fn in one write transaction.
func (s *Store) inTx(ctx context.Context, fn func(q *Queries) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := fn(s.q.WithTx(tx)); err != nil {
		return err
	}
	return tx.Commit()
}

// notFound maps "no row" to db.ErrNotFound.
func notFound(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return db.ErrNotFound
	}
	return err
}

func nullTime(t time.Time) sql.NullTime { return sql.NullTime{Time: t, Valid: true} }

func (s *Store) createUser(ctx context.Context, email, passwordHash string) (int64, error) {
	id, err := s.q.CreateUser(ctx, CreateUserParams{Email: email, PasswordHash: passwordHash, Now: db.Now()})
	if db.IsUniqueViolation(err) {
		return 0, errEmailTaken
	}
	return id, err
}

func (s *Store) userByEmail(ctx context.Context, email string) (User, string, error) {
	r, err := s.q.UserByEmail(ctx, email)
	u := User{ID: r.ID, Email: r.Email, EmailVerified: r.EmailVerifiedAt.Valid, HasPassword: r.PasswordHash != ""}
	return u, r.PasswordHash, notFound(err)
}

// createGoogleUser adds an account that signs in with Google only.
func (s *Store) createGoogleUser(ctx context.Context, email, googleSub string) (int64, error) {
	id, err := s.q.CreateGoogleUser(ctx, CreateGoogleUserParams{
		Email: email, GoogleSub: sql.NullString{String: googleSub, Valid: true}, Now: nullTime(db.Now()),
	})
	if db.IsUniqueViolation(err) {
		return 0, errEmailTaken
	}
	return id, err
}

func (s *Store) userByGoogle(ctx context.Context, googleSub string) (User, error) {
	r, err := s.q.UserByGoogle(ctx, sql.NullString{String: googleSub, Valid: true})
	return User{ID: r.ID, Email: r.Email}, notFound(err)
}

// googleSubByEmail returns the account with this email, the Google ID
// linked to it ("" if none), and whether its email is confirmed.
func (s *Store) googleSubByEmail(ctx context.Context, email string) (id int64, googleSub string, verified bool, err error) {
	r, err := s.q.UserByEmail(ctx, email)
	return r.ID, r.GoogleSub.String, r.EmailVerifiedAt.Valid, notFound(err)
}

// linkGoogle links a Google ID to an account that has none yet, which
// confirms its email. If the email was not confirmed before, whoever set the
// password never proved they own the address, so the password and every
// session are dropped: only the Google account gets in from now on.
func (s *Store) linkGoogle(ctx context.Context, userID int64, googleSub string, verified bool) error {
	return s.inTx(ctx, func(q *Queries) error {
		n, err := q.LinkGoogle(ctx, LinkGoogleParams{
			GoogleSub: sql.NullString{String: googleSub, Valid: true}, Now: nullTime(db.Now()),
			KeepPassword: verified, ID: userID,
		})
		if err != nil {
			return err
		}
		if n != 1 {
			return errOtherGoogle // linked by a concurrent sign-in
		}
		if !verified {
			return q.DeleteUserSessions(ctx, userID)
		}
		return nil
	})
}

// passwordHash returns the account's password hash ("" if it has none).
func (s *Store) passwordHash(ctx context.Context, userID int64) (string, error) {
	return s.q.PasswordHash(ctx, userID)
}

// deleteUser deletes the account and, through ON DELETE CASCADE, everything
// it owns.
func (s *Store) deleteUser(ctx context.Context, userID int64) error {
	return s.q.DeleteUser(ctx, userID)
}

// createEmailToken stores a confirmation link's token hash, replacing any
// earlier ones, so only the newest link works.
func (s *Store) createEmailToken(ctx context.Context, userID int64, email string, tokenHash []byte, expires time.Time) error {
	return s.inTx(ctx, func(q *Queries) error {
		if err := q.DeleteEmailTokens(ctx, userID); err != nil {
			return err
		}
		return q.CreateEmailToken(ctx, CreateEmailTokenParams{
			TokenHash: tokenHash, UserID: userID, Email: email, ExpiresAt: expires.UTC(), Now: db.Now(),
		})
	})
}

// verifyEmail uses up a confirmation token and marks its address confirmed,
// if the token is unexpired and the account still has that address.
func (s *Store) verifyEmail(ctx context.Context, tokenHash []byte) error {
	return s.inTx(ctx, func(q *Queries) error {
		now := db.Now()
		userID, err := q.UseEmailToken(ctx, UseEmailTokenParams{TokenHash: tokenHash, Now: now})
		if err != nil {
			return notFound(err)
		}
		return q.ConfirmEmail(ctx, ConfirmEmailParams{Now: nullTime(now), ID: userID})
	})
}

func (s *Store) createSession(ctx context.Context, userID int64, tokenHash []byte, expires time.Time) error {
	return s.q.CreateSession(ctx, CreateSessionParams{
		TokenHash: tokenHash, UserID: userID, ExpiresAt: expires.UTC(), Now: db.Now(),
	})
}

// userBySession returns the user that owns an unexpired session.
func (s *Store) userBySession(ctx context.Context, tokenHash []byte) (User, error) {
	r, err := s.q.UserBySession(ctx, UserBySessionParams{TokenHash: tokenHash, Now: db.Now()})
	if err != nil {
		return User{}, notFound(err)
	}
	return User{
		ID: r.ID, Email: r.Email, EmailVerified: r.EmailVerifiedAt.Valid,
		HasPassword: r.PasswordHash != "", Demo: r.DemoExpiresAt.Valid,
	}, nil
}

func (s *Store) deleteSession(ctx context.Context, tokenHash []byte) error {
	return s.q.DeleteSession(ctx, tokenHash)
}

func (s *Store) deleteExpiredSessions(ctx context.Context) error {
	return s.q.DeleteExpiredSessions(ctx, db.Now())
}

-- Users

-- name: CreateUser :one
INSERT INTO users (email, password_hash, created_at)
VALUES (sqlc.arg(email), sqlc.arg(password_hash), sqlc.arg(now))
RETURNING id;

-- name: CreateGoogleUser :one
INSERT INTO users (email, password_hash, google_sub, email_verified_at, created_at)
VALUES (sqlc.arg(email), '', sqlc.arg(google_sub), sqlc.arg(now), sqlc.arg(now))
RETURNING id;

-- name: CreateDemoUser :one
INSERT INTO users (email, password_hash, email_verified_at, demo_expires_at, created_at)
VALUES (sqlc.arg(email), '', sqlc.arg(now), sqlc.arg(expires), sqlc.arg(now))
RETURNING id;

-- name: UserByEmail :one
SELECT id, email, password_hash, google_sub, email_verified_at FROM users WHERE email = sqlc.arg(email);

-- name: UserByGoogle :one
SELECT id, email FROM users WHERE google_sub = sqlc.arg(google_sub);

-- name: PasswordHash :one
SELECT password_hash FROM users WHERE id = sqlc.arg(id);

-- Links a Google ID to an account that has none yet, which confirms its
-- email. keep_password false clears the password.
-- name: LinkGoogle :execrows
UPDATE users SET google_sub = sqlc.arg(google_sub),
    email_verified_at = coalesce(email_verified_at, sqlc.arg(now)),
    password_hash = CASE WHEN CAST(sqlc.arg(keep_password) AS BOOLEAN) THEN password_hash ELSE '' END
WHERE id = sqlc.arg(id) AND google_sub IS NULL;

-- name: ConfirmEmail :exec
UPDATE users SET email_verified_at = coalesce(email_verified_at, sqlc.arg(now)) WHERE id = sqlc.arg(id);

-- name: SetPassword :exec
UPDATE users SET password_hash = sqlc.arg(password_hash),
    email_verified_at = coalesce(email_verified_at, sqlc.arg(now))
WHERE id = sqlc.arg(id);

-- name: DeleteUser :exec
DELETE FROM users WHERE id = sqlc.arg(id);

-- name: DeleteExpiredDemos :exec
DELETE FROM users WHERE demo_expires_at <= sqlc.arg(now);

-- Sessions

-- name: CreateSession :exec
INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
VALUES (sqlc.arg(token_hash), sqlc.arg(user_id), sqlc.arg(expires_at), sqlc.arg(now));

-- name: UserBySession :one
SELECT u.id, u.email, u.password_hash, u.email_verified_at, u.demo_expires_at
FROM sessions s JOIN users u ON u.id = s.user_id
WHERE s.token_hash = sqlc.arg(token_hash) AND s.expires_at > sqlc.arg(now);

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = sqlc.arg(token_hash);

-- name: DeleteUserSessions :exec
DELETE FROM sessions WHERE user_id = sqlc.arg(user_id);

-- name: DeleteExpiredSessions :exec
DELETE FROM sessions WHERE expires_at <= sqlc.arg(now);

-- Email confirmation links

-- name: DeleteEmailTokens :exec
DELETE FROM email_tokens WHERE user_id = sqlc.arg(user_id);

-- name: CreateEmailToken :exec
INSERT INTO email_tokens (token_hash, user_id, email, expires_at, created_at)
VALUES (sqlc.arg(token_hash), sqlc.arg(user_id), sqlc.arg(email), sqlc.arg(expires_at), sqlc.arg(now));

-- Uses up a confirmation token if it is unexpired and the account still has
-- the address it went to.
-- name: UseEmailToken :one
DELETE FROM email_tokens
WHERE token_hash = sqlc.arg(token_hash) AND expires_at > sqlc.arg(now)
  AND email = (SELECT u.email FROM users u WHERE u.id = email_tokens.user_id)
RETURNING user_id;

-- Password reset links

-- name: PasswordTokenSince :one
SELECT EXISTS (SELECT 1 FROM password_tokens WHERE user_id = sqlc.arg(user_id) AND created_at > sqlc.arg(since));

-- name: DeletePasswordTokens :exec
DELETE FROM password_tokens WHERE user_id = sqlc.arg(user_id);

-- name: CreatePasswordToken :exec
INSERT INTO password_tokens (token_hash, user_id, email, expires_at, created_at)
VALUES (sqlc.arg(token_hash), sqlc.arg(user_id), sqlc.arg(email), sqlc.arg(expires_at), sqlc.arg(now));

-- name: UsePasswordToken :one
DELETE FROM password_tokens
WHERE token_hash = sqlc.arg(token_hash) AND expires_at > sqlc.arg(now)
  AND email = (SELECT u.email FROM users u WHERE u.id = password_tokens.user_id)
RETURNING user_id, email;

-- Android sign-in codes

-- name: DeleteExpiredAppCodes :exec
DELETE FROM app_codes WHERE expires_at <= sqlc.arg(now);

-- name: CreateAppCode :exec
INSERT INTO app_codes (code_hash, user_id, challenge, expires_at)
VALUES (sqlc.arg(code_hash), sqlc.arg(user_id), sqlc.arg(challenge), sqlc.arg(expires_at));

-- name: UseAppCode :one
DELETE FROM app_codes WHERE code_hash = sqlc.arg(code_hash) AND expires_at > sqlc.arg(now)
RETURNING user_id, challenge;

-- Helpers: people an owner lets open their records

-- name: ListHelpers :many
SELECT email FROM helpers WHERE owner_id = sqlc.arg(owner_id) ORDER BY created_at, email;

-- name: CountHelpers :one
SELECT count(*) FROM helpers WHERE owner_id = sqlc.arg(owner_id);

-- name: AddHelper :exec
INSERT INTO helpers (owner_id, email, created_at)
VALUES (sqlc.arg(owner_id), sqlc.arg(email), sqlc.arg(now))
ON CONFLICT (owner_id, email) DO NOTHING;

-- name: RemoveHelper :exec
DELETE FROM helpers WHERE owner_id = sqlc.arg(owner_id) AND email = sqlc.arg(email);

-- name: ListOwners :many
SELECT u.id, u.email FROM helpers h JOIN users u ON u.id = h.owner_id
WHERE h.email = sqlc.arg(email) ORDER BY u.email;

-- name: HelpedOwner :one
SELECT u.id, u.email FROM helpers h JOIN users u ON u.id = h.owner_id
WHERE h.email = sqlc.arg(email) AND u.id = sqlc.arg(owner_id);

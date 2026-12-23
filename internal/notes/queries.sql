-- name: ListNotes :many
SELECT id, body, created_at FROM notes
WHERE user_id = sqlc.arg(user_id)
ORDER BY created_at DESC, id DESC;

-- name: CreateNote :one
INSERT INTO notes (user_id, body, created_at)
VALUES (sqlc.arg(user_id), sqlc.arg(body), sqlc.arg(created_at))
RETURNING id;

-- name: DeleteNote :execrows
DELETE FROM notes WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

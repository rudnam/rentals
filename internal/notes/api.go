package notes

import "time"

// The JSON this feature sends; scripts/gen.sh turns it into TypeScript
// (web/src/gen/).

type Note struct {
	ID        int64     `json:"id"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
}

package account

// The JSON this feature sends. scripts/gen.sh turns the types in each
// feature's api.go into TypeScript (web/src/gen/), so the web app can't
// drift from the server.

// Me is the signed-in account (GET /api/me, and sign-in and sign-up).
type Me struct {
	Email string `json:"email"`
	// False for accounts that only sign in with Google.
	HasPassword bool `json:"has_password"`
	// The server emailed a link to confirm the address, and it hasn't been opened yet.
	ConfirmEmail bool `json:"confirm_email"`
	// Always false: there was a demo, and installed Android apps still read this.
	Demo bool `json:"demo"`
	// The new session's token, for the Android app only.
	Token string `json:"token,omitempty"`
}

// AuthOptions tells the sign-in page which ways to sign in exist.
type AuthOptions struct {
	Google bool `json:"google"`
	// Always false, as in Me: it hides the demo in installed Android apps.
	Demo bool `json:"demo"`
	// A forgotten password can be reset by email.
	Reset bool `json:"reset"`
}

// Access is who can open whose records (GET /api/access).
type Access struct {
	// The people this account lets open its records, by email address.
	Helpers []string `json:"helpers"`
	// The accounts whose records this one may open.
	Owners []Owner `json:"owners"`
}

// Owner is an account that let this one open its records: sent as the
// X-Account header, its ID makes /api/rentals requests about its records.
type Owner struct {
	ID    int64  `json:"id"`
	Email string `json:"email"`
}

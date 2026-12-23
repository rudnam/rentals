// Command seed fills an account with sample data through the API, so a
// preview has something on its screens. preview.sh runs it against its fresh
// database:
//
//	go run ./e2e/seed -url http://server:8080 -email preview@example.com -password preview-password
//
// It goes through the API, as a user would, so it needs no access to the
// database and keeps working as the schema changes.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/http/cookiejar"
	"strings"
	"time"

	"github.com/rudnam/rentals/internal/rentals"
)

func main() {
	base := flag.String("url", "http://localhost:8080", "the app's address")
	email := flag.String("email", "preview@example.com", "account to fill")
	password := flag.String("password", "preview-password", "its password")
	flag.Parse()

	jar, _ := cookiejar.New(nil)
	c := &client{base: *base, http: &http.Client{Jar: jar, Timeout: 30 * time.Second}}
	c.must("POST", "/api/login", map[string]string{"email": *email, "password": *password})
	c.must("POST", "/api/rentals/months", map[string]string{"starts_on": "2026-11-11", "ends_on": "2026-12-10", "cut_off_on": "2026-12-19"})
	c.must("POST", "/api/rentals/properties", map[string]string{"name": "Sample building"})
	property := c.book.Properties[0].ID
	units := []string{"1A", "1B", "2A", "2B"}
	for i, code := range units {
		c.must("POST", "/api/rentals/units", map[string]any{
			"code": code, "property_id": property, "section": "Floor " + code[:1], "water": "billed",
			"rent": 6000 + 500*i, "reading": 100 * i, "vacant": code == "2B",
		})
		unit := c.book.Units[len(c.book.Units)-1].ID
		c.must("PUT", fmt.Sprintf("/api/rentals/units/%d/reading", unit), map[string]any{"previous": 100 * i, "present": 100*i + 5 + i})
	}
	bills := []map[string]any{{"name": "Main", "usage": 26, "amount": 1170}}
	c.must("PUT", fmt.Sprintf("/api/rentals/months/%d/bills", c.book.Months[0].ID), map[string]any{"bills": bills})
	fmt.Printf("Added a month with %d sample units for %s\n", len(units), *email)
}

type client struct {
	base string
	http *http.Client
	book rentals.Book // as the last change left it
}

// must sends body as JSON and stops the program on anything but a 2xx. The
// Origin header passes the app's cross-site check, as a browser's would.
func (c *client) must(method, path string, body any) {
	b, err := json.Marshal(body)
	if err != nil {
		log.Fatal(err)
	}
	req, err := http.NewRequest(method, c.base+path, bytes.NewReader(b))
	if err != nil {
		log.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", c.base)
	res, err := c.http.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		var e struct{ Error string }
		_ = json.NewDecoder(res.Body).Decode(&e)
		log.Fatalf("%s %s: %s %s", method, path, res.Status, e.Error)
	}
	if strings.HasPrefix(path, "/api/rentals/") {
		c.book = rentals.Book{}
		if err := json.NewDecoder(res.Body).Decode(&c.book); err != nil {
			log.Fatal(err)
		}
	}
}

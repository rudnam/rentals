package server_test

import (
	"testing"
	"time"

	"github.com/rudnam/rentals/internal/config"
	"github.com/rudnam/rentals/internal/db"
)

func withDemo(c *config.Config) {
	c.Demo = true
}

type meJSON struct {
	Email string `json:"email"`
	Demo  bool   `json:"demo"`
}

func startDemo(t *testing.T, c *client, lang string) meJSON {
	t.Helper()
	c.headers["Accept-Language"] = lang
	var me meJSON
	if code := c.do("POST", "/api/demo", map[string]string{"tz": "Asia/Manila"}, &me); code != 201 {
		t.Fatalf("POST /api/demo: %d", code)
	}
	if !me.Demo {
		t.Fatalf("not a demo: %+v", me)
	}
	return me
}

func TestDemoSeedsRentals(t *testing.T) {
	ts := newTestServer(t, withDemo)
	c := newClient(t, ts)
	var opts struct{ Demo bool }
	if c.do("GET", "/api/auth/options", nil, &opts); !opts.Demo {
		t.Fatal("options don't offer the demo")
	}
	startDemo(t, c, "en")

	var dash struct {
		Period            struct{ Label string } `json:"period"`
		Units             []struct{ Code string } `json:"units"`
		TotalManilaBill   float64                 `json:"total_manila_bill"`
		TotalInhouseUsage float64                 `json:"total_inhouse_usage"`
		RatePerCum        float64                 `json:"rate_per_cum"`
	}
	if code := c.do("GET", "/api/rentals/dashboard", nil, &dash); code != 200 {
		t.Fatalf("GET /api/rentals/dashboard: %d", code)
	}
	if dash.Period.Label != "Nov 11 - Dec 10" {
		t.Errorf("period label = %q, want Nov 11 - Dec 10", dash.Period.Label)
	}
	if len(dash.Units) < 35 {
		t.Errorf("units = %d, want >= 35", len(dash.Units))
	}
	if dash.TotalManilaBill != 6167 {
		t.Errorf("total_manila_bill = %v, want 6167", dash.TotalManilaBill)
	}
	if dash.TotalInhouseUsage != 138 {
		t.Errorf("total_inhouse_usage = %v, want 138", dash.TotalInhouseUsage)
	}
	if dash.RatePerCum != 44.69 {
		t.Errorf("rate_per_cum = %v, want 44.69", dash.RatePerCum)
	}
}

func TestDemoIsDeleted(t *testing.T) {
	ts, conn := newTestServerDB(t, withDemo)
	demos := func() (n int) {
		t.Helper()
		if err := conn.QueryRow(`SELECT count(*) FROM users WHERE demo_expires_at IS NOT NULL`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	// Ending a demo deletes it.
	c := newClient(t, ts)
	startDemo(t, c, "en")
	if c.do("POST", "/api/logout", nil, nil); demos() != 0 {
		t.Errorf("%d demos left after signing out", demos())
	}

	// One whose day is up goes when the next demo starts.
	startDemo(t, newClient(t, ts), "en")
	if _, err := conn.Exec(`UPDATE users SET demo_expires_at = ?`, db.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	startDemo(t, newClient(t, ts), "en")
	if n := demos(); n != 1 {
		t.Errorf("%d demos; the expired one should be gone", n)
	}
	var orphans int
	conn.QueryRow(`SELECT count(*) FROM units WHERE user_id NOT IN (SELECT id FROM users)`).Scan(&orphans)
	if orphans != 0 {
		t.Errorf("%d records outlived their demo", orphans)
	}
}

func TestDemoCanBeOff(t *testing.T) {
	ts := newTestServer(t) // Demo false
	c := newClient(t, ts)
	var opts struct{ Demo bool }
	if c.do("GET", "/api/auth/options", nil, &opts); opts.Demo {
		t.Error("options offer a demo that is off")
	}
	if code := c.do("POST", "/api/demo", map[string]string{}, nil); code != 404 {
		t.Errorf("POST /api/demo when off: %d, want 404", code)
	}
	if code := c.do("POST", "/api/signup", map[string]string{"email": "demo-1@demo.invalid", "password": password}, nil); code != 400 {
		t.Errorf("sign-up as a demo address: %d, want 400", code)
	}
}

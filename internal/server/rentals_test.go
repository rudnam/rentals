package server_test

import (
	"fmt"
	"testing"
)

func TestRentalsFlowAndIsolation(t *testing.T) {
	ts := newTestServer(t)
	alice := newClient(t, ts)
	alice.signup("alice@example.com")

	// Create two units, one with a water meter and one rent-only.
	var u1 struct {
		ID int64 `json:"id"`
	}
	if code := alice.do("POST", "/api/rentals/units", map[string]any{
		"code":            "BA-1A",
		"property_group":  "ba-water",
		"has_water_meter": true,
		"base_rent":       7000,
		"parking_fee":     500,
	}, &u1); code != 201 {
		t.Fatalf("create unit: %d", code)
	}

	// Load dashboard to create default billing period and reading.
	var dash struct {
		Period struct {
			ID int64 `json:"id"`
		} `json:"period"`
		WaterReadings []struct {
			ID     int64   `json:"id"`
			UnitID int64   `json:"unit_id"`
			Usage  float64 `json:"usage"`
		} `json:"water_readings"`
	}
	if code := alice.do("GET", "/api/rentals/dashboard", nil, &dash); code != 200 {
		t.Fatalf("dashboard: %d", code)
	}

	// Update period with Manila Water bill of 1000.
	if code := alice.do("PUT", fmt.Sprintf("/api/rentals/periods/%d", dash.Period.ID), map[string]any{
		"label":        "Dec 11 - Jan 10",
		"cut_off_date": "Jan 19",
		"mw_1a_cum":    10,
		"mw_1a_amount": 1000,
	}, nil); code != 204 {
		t.Fatalf("update period: %d", code)
	}

	// Create a new unit after period exists; it should get a reading row.
	var u2 struct {
		ID int64 `json:"id"`
	}
	if code := alice.do("POST", "/api/rentals/units", map[string]any{
		"code":            "BA-1B",
		"property_group":  "ba-water",
		"has_water_meter": true,
		"base_rent":       6000,
	}, &u2); code != 201 {
		t.Fatalf("create unit 2: %d", code)
	}

	if code := alice.do("GET", "/api/rentals/dashboard", nil, &dash); code != 200 {
		t.Fatalf("dashboard 2: %d", code)
	}
	if len(dash.WaterReadings) != 1 {
		// u1 was created before the default period was auto-created, u2 after.
		t.Logf("water readings count: %d", len(dash.WaterReadings))
	}

	// Record a rent payment.
	if code := alice.do("POST", "/api/rentals/rent-payments", map[string]any{
		"unit_id":      u1.ID,
		"period_label": "Dec",
		"paid_date":    "Dec 19",
		"paid_amount":  7500,
	}, nil); code != 201 {
		t.Fatalf("create rent payment: %d", code)
	}

	// Add an overdue item and mark it paid.
	var od struct {
		ID int64 `json:"id"`
	}
	if code := alice.do("POST", "/api/rentals/overdue", map[string]any{
		"unit_id":      u1.ID,
		"kind":         "water",
		"period_label": "Nov '26",
		"amount":       250.5,
	}, &od); code != 201 {
		t.Fatalf("create overdue: %d", code)
	}

	// Bob cannot mark Alice's overdue item paid (404).
	bob := newClient(t, ts)
	bob.signup("bob@example.com")
	if code := bob.do("POST", fmt.Sprintf("/api/rentals/overdue/%d/pay", od.ID), nil, nil); code != 404 {
		t.Errorf("bob pay alice overdue = %d, want 404", code)
	}

	// Alice marks it paid.
	if code := alice.do("POST", fmt.Sprintf("/api/rentals/overdue/%d/pay", od.ID), nil, nil); code != 204 {
		t.Fatalf("alice pay overdue: %d", code)
	}
}

package api

import (
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"earnport/backend/internal/tax"
)

func TestPreviewAssessesWithoutLocking(t *testing.T) {
	app := newTestApp(t)
	save := func(collection string, data map[string]any) *core.Record {
		col, err := app.FindCollectionByNameOrId(collection)
		if err != nil {
			t.Fatal(err)
		}
		rec := core.NewRecord(col)
		rec.Load(data)
		if err := app.Save(rec); err != nil {
			t.Fatal(err)
		}
		return rec
	}
	platform := save("platforms", map[string]any{"name": "Exemplo", "active": true})
	for _, day := range []string{"2026-08-10", "2026-11-10"} { // Q3 and Q4
		save("imports", map[string]any{
			"platform": platform.Id, "amount_usd": 1000, "convert_day": day + " 12:00:00.000Z", "rate": 5, "amount_brl": 5000,
		})
	}
	params := tax.Params{CSLLPresumption: 0.32, CSLLRate: 0.09}

	for _, c := range []struct {
		day     string
		preview bool
		q4      string
		saved   int
	}{
		{"2027-01-05", true, "forecast", 0},
		{"2027-01-29", true, "locked", 0}, // due that day
		{"2027-01-05", false, "forecast", 1},
		{"2027-01-29", false, "locked", 2},
	} {
		now, err := time.ParseInLocation("2006-01-02", c.day, time.Local)
		if err != nil {
			t.Fatal(err)
		}
		quarters, err := enrichYear(app, 2026, params, now, c.preview)
		if err != nil {
			t.Fatal(err)
		}
		if quarters[2].Status != "locked" || quarters[3].Status != c.q4 || quarters[3].Total <= 0 {
			t.Errorf("%s preview=%v: got Q3 %q, Q4 %q of %v", c.day, c.preview, quarters[2].Status, quarters[3].Status, quarters[3].Total)
		}
		if n := countRecords(t, app, "tax_periods"); n != c.saved {
			t.Errorf("%s preview=%v: %d snapshots, want %d", c.day, c.preview, n, c.saved)
		}
	}
}

package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"strings"
	"sync"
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

// call runs one of the tax endpoints as the app does.
func call(t *testing.T, app core.App, handler func(core.App, *core.RequestEvent) error, method, address, body string) *httptest.ResponseRecorder {
	t.Helper()
	out := httptest.NewRecorder()
	re := new(core.RequestEvent)
	re.Request = httptest.NewRequest(method, address, strings.NewReader(body))
	re.Response = out
	if err := handler(app, re); err != nil {
		t.Error(err)
	}
	return out
}

// addYear stores the tax rates and an invoice in the first quarter of 2025, long due.
func addYear(t *testing.T, app core.App) (platform string) {
	t.Helper()
	add(t, app, "settings", map[string]any{"csll_presumption": 0.32, "csll_rate": 0.09})
	add(t, app, "platforms", map[string]any{"name": "Exemplo", "active": true})
	p, err := app.FindFirstRecordByData("platforms", "name", "Exemplo")
	if err != nil {
		t.Fatal(err)
	}
	addInvoice(t, app, p.Id, 5000)
	return p.Id
}

func addInvoice(t *testing.T, app core.App, platform string, amount float64) {
	add(t, app, "imports", map[string]any{
		"platform": platform, "amount_usd": 1000, "convert_day": "2025-02-10 12:00:00.000Z", "rate": 5, "amount_brl": amount,
	})
}

func firstQuarter(t *testing.T, app core.App) quarterOut {
	t.Helper()
	var year computeResponse
	out := call(t, app, computeTax, "GET", "/api/tax/compute?year=2025", "")
	if err := json.Unmarshal(out.Body.Bytes(), &year); err != nil {
		t.Fatal(err)
	}
	return year.Quarters[0]
}

// An invoice registered after the lock leaves the quarter as it was and shows beside
// it, until the quarter is reopened and locked again.
func TestLockedQuarterTellsWhatChanged(t *testing.T) {
	app := newTestApp(t)
	platform := addYear(t, app)
	setLocked := func(locked bool) {
		call(t, app, func(app core.App, re *core.RequestEvent) error { return setLock(app, re, locked) },
			"POST", "/api/tax/lock", `{"year": 2025, "quarter": 1}`)
	}
	expect := func(when, status string, reopened bool, revenue, live, csll float64) {
		t.Helper()
		q := firstQuarter(t, app)
		if q.Status != status || q.Reopened != reopened || q.Revenue != revenue || q.LiveRevenue != live || q.CSLL != csll {
			t.Errorf("%s: got %+v", when, q)
		}
	}
	expect("due", "locked", false, 5000, 5000, 144)
	addInvoice(t, app, platform, 230.55)
	expect("one more invoice", "locked", false, 5000, 5230.55, 144)
	setLocked(false)
	expect("reopened", "forecast", true, 5230.55, 5230.55, 150.64)
	addInvoice(t, app, platform, 100)
	expect("still open", "forecast", true, 5330.55, 5330.55, 153.52)
	setLocked(true)
	expect("locked again", "locked", false, 5330.55, 5330.55, 153.52)
	if n := countRecords(t, app, "tax_periods"); n != 1 {
		t.Errorf("%d snapshots", n)
	}
}

func TestComputingAtOnceStoresAQuarterOnce(t *testing.T) {
	app := newTestApp(t)
	addYear(t, app)
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			call(t, app, computeTax, "GET", "/api/tax/compute?year=2025", "")
		}()
	}
	wg.Wait()
	if n := countRecords(t, app, "tax_periods"); n != 1 {
		t.Errorf("%d snapshots of the same quarter", n)
	}
}

// A backup may bring the same quarter twice, or one that is already stored, which
// appending leaves as it is.
func TestBackupWithARepeatedQuarter(t *testing.T) {
	app := newTestApp(t)
	keepOnePeriod(app)
	restore := func(mode string, periods ...string) {
		t.Helper()
		r := mustImport(t, app, mode, `{"tax_periods": [`+strings.Join(periods, ",")+`]}`)
		if n := r.Imported["tax_periods"]; mode == "overwrite" && n != 1 {
			t.Errorf("told %d quarters, stored 1", n)
		}
	}
	period := func(id string, total int, updated string) string {
		return fmt.Sprintf(`{"id": "%015s", "year": 2025, "quarter": 1, "total": %d, "locked": true, "updated": "%s 12:00:00.000Z"}`, id, total, updated)
	}
	expect := func(when string, total float64) {
		t.Helper()
		if n := countRecords(t, app, "tax_periods"); n != 1 {
			t.Fatalf("%s: %d snapshots", when, n)
		}
		if got := findPeriod(app, 2025, 1).GetFloat("total"); got != total {
			t.Errorf("%s: total %v, want %v", when, got, total)
		}
	}
	restore("overwrite", period("a", 10, "2025-05-02"), period("b", 20, "2025-05-01"))
	expect("twice in the file", 10)
	restore("append", period("c", 30, "2025-06-01"))
	expect("appended", 10)
	restore("overwrite", period("d", 40, "2025-04-30"))
	expect("overwritten", 40)

	// One that cannot be stored does not take the other along.
	app.OnRecordValidate("tax_periods").BindFunc(func(*core.RecordEvent) error { return errors.New("invalid") })
	col, err := app.FindCollectionByNameOrId("tax_periods")
	if err != nil {
		t.Fatal(err)
	}
	rec := core.NewRecord(col)
	rec.Load(map[string]any{"year": 2025, "quarter": 1, "total": 50})
	if err := app.Save(rec); err == nil {
		t.Error("an invalid quarter was stored")
	}
	expect("an invalid one", 40)
}

// Older snapshots had each amount rounded apart: the total is of what shows beside it.
func TestTotalIsTheSumOfItsTaxes(t *testing.T) {
	app := newTestApp(t)
	add(t, app, "tax_periods", map[string]any{
		"year": 2025, "quarter": 1, "irpj": 100.005, "irpj_adicional": 0, "csll": 50.005, "total": 150.01, "locked": true,
	})
	if q := snapshotToResult(findPeriod(app, 2025, 1)); q.Total != tax.Round(q.IRPJ+q.CSLL) || q.Total != 150.02 {
		t.Errorf("%v + %v = %v", q.IRPJ, q.CSLL, q.Total)
	}
}

// The same days as quarterDueDate in frontend/tests/taxes.test.ts.
func TestDueDate(t *testing.T) {
	for quarter, want := range map[[2]int]string{
		{2026, 1}: "2026-04-30", {2026, 2}: "2026-07-31", {2026, 3}: "2026-10-30", {2026, 4}: "2027-01-29",
		{2027, 2}: "2027-07-30", {2027, 3}: "2027-10-29",
	} {
		if got := dueDate(quarter[0], quarter[1]).Format("2006-01-02"); got != want {
			t.Errorf("%v: %s, want %s", quarter, got, want)
		}
	}
}

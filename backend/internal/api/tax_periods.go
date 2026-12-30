package api

import (
	"fmt"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"earnport/backend/internal/tax"
)

// quarterOut is a quarter result enriched with its lock status and due date.
type quarterOut struct {
	tax.QuarterResult
	Status  string `json:"status"`   // "locked" | "forecast"
	DueDate string `json:"due_date"` // YYYY-MM-DD
	// What its invoices add up to now. A locked quarter keeps `revenue` as it was.
	LiveRevenue float64 `json:"live_revenue"`
	Reopened    bool    `json:"reopened"` // unlocked for correction, and not locked again yet
}

// assessment is held while quarters are computed and saved, so that two requests at
// once do not both store the same one.
var assessment sync.Mutex

// keepOnePeriod settles a quarter that a backup from before the unique index brings
// twice: there can be only one, and the one updated last stays, as in
// migrations/1752160000_tax_period_unique.go. Appending never gets here with a quarter
// already stored (uniqueKeys in import.go).
func keepOnePeriod(app core.App) {
	app.OnRecordCreate("tax_periods").BindFunc(func(e *core.RecordEvent) error {
		stored := findPeriod(e.App, e.Record.GetInt("year"), e.Record.GetInt("quarter"))
		if stored == nil || stored.Id == e.Record.Id {
			return e.Next()
		}
		updated := e.Record.GetDateTime("updated") // empty on a new one
		if !updated.IsZero() && updated.Time().Before(stored.GetDateTime("updated").Time()) {
			return nil // not saved
		}
		// The stored one only goes if the other can take its place.
		app := e.App
		defer func() { e.App = app }()
		return app.RunInTransaction(func(tx core.App) error {
			e.App = tx
			if err := tx.Delete(stored); err != nil {
				return err
			}
			return e.Next()
		})
	})
}

// dueDate returns the IRPJ/CSLL payment due date for a quarter: the last
// business day of the month following the quarter end (holidays not considered).
func dueDate(year, quarter int) time.Time {
	endMonth := quarter * 3 // 3, 6, 9, 12
	dueMonth := time.Month(endMonth%12 + 1)
	dueYear := year
	if endMonth == 12 {
		dueYear++
	}
	firstOfDue := time.Date(dueYear, dueMonth, 1, 0, 0, 0, 0, time.Local)
	last := firstOfDue.AddDate(0, 1, 0).AddDate(0, 0, -1)
	for last.Weekday() == time.Saturday || last.Weekday() == time.Sunday {
		last = last.AddDate(0, 0, -1)
	}
	return last
}

// dateOnOrAfter reports whether a's calendar date is >= b's calendar date.
func dateOnOrAfter(a, b time.Time) bool {
	ay, am, ad := a.Date()
	by, bm, bd := b.Date()
	return time.Date(ay, am, ad, 0, 0, 0, 0, time.Local).
		Compare(time.Date(by, bm, bd, 0, 0, 0, 0, time.Local)) >= 0
}

func findPeriod(app core.App, year, quarter int) *core.Record {
	rec, _ := app.FindFirstRecordByFilter(
		"tax_periods", fmt.Sprintf("year=%d && quarter=%d", year, quarter))
	return rec
}

func snapshotToResult(rec *core.Record) tax.QuarterResult {
	amount := func(field string) float64 { return tax.Round(rec.GetFloat(field)) }
	irpj, adicional, csll := amount("irpj"), amount("irpj_adicional"), amount("csll")
	return tax.QuarterResult{
		Quarter:       rec.GetInt("quarter"),
		Revenue:       amount("revenue"),
		BaseIRPJ:      amount("base_irpj"),
		IRPJ:          irpj,
		IRPJAdicional: adicional,
		BaseCSLL:      amount("base_csll"),
		CSLL:          csll,
		// Not the stored one: older ones were rounded apart, a cent from what shows beside it.
		Total: tax.Round(irpj + adicional + csll),
	}
}

func saveSnapshot(app core.App, year int, r tax.QuarterResult, locked bool) error {
	rec := findPeriod(app, year, r.Quarter)
	if rec == nil {
		col, err := app.FindCollectionByNameOrId("tax_periods")
		if err != nil {
			return err
		}
		rec = core.NewRecord(col)
		rec.Set("year", year)
		rec.Set("quarter", r.Quarter)
	}
	rec.Set("revenue", r.Revenue)
	rec.Set("base_irpj", r.BaseIRPJ)
	rec.Set("irpj", r.IRPJ)
	rec.Set("irpj_adicional", r.IRPJAdicional)
	rec.Set("base_csll", r.BaseCSLL)
	rec.Set("csll", r.CSLL)
	rec.Set("total", r.Total)
	rec.Set("locked", locked)
	return app.Save(rec)
}

// enrichYear computes the four quarters and applies the lock state machine:
//   - locked record       -> return its frozen snapshot
//   - unlocked record      -> live forecast (user opened it for correction)
//   - no record, past due  -> auto-lock: persist a snapshot and return it
//   - no record, not due   -> live forecast
//
// With preview nothing is written: a past-due quarter without a record comes back
// locked all the same, but is not saved.
//
// Every quarter carries the revenue its invoices add up to now, so that one that no
// longer agrees with its snapshot can be told; reopening and locking it again takes it.
//
// Locked quarters contribute their frozen revenue to the cumulative IRPJ
// presumption tiering so forecasts stay consistent.
func enrichYear(app core.App, year int, params tax.Params, now time.Time, preview bool) ([]quarterOut, error) {
	revenue, err := revenueByQuarter(app, year)
	if err != nil {
		return nil, err
	}

	live := revenue
	periods := map[int]*core.Record{}
	for q := 1; q <= 4; q++ {
		if rec := findPeriod(app, year, q); rec != nil {
			periods[q] = rec
			if rec.GetBool("locked") {
				revenue[q-1] = rec.GetFloat("revenue")
			}
		}
	}

	computed := tax.ComputeYear(revenue, params)

	out := make([]quarterOut, 4)
	for i := 0; i < 4; i++ {
		q := i + 1
		due := dueDate(year, q)
		rec := periods[q]

		out[i] = quarterOut{QuarterResult: computed[i], Status: "forecast", DueDate: due.Format("2006-01-02"), LiveRevenue: live[i]}
		switch {
		case rec != nil && rec.GetBool("locked"):
			out[i].QuarterResult, out[i].Status = snapshotToResult(rec), "locked"
		case rec != nil: // explicitly unlocked -> forecast
			out[i].Reopened = true
		case dateOnOrAfter(now, due) && computed[i].Revenue > 0: // auto-lock past-due with data
			if !preview {
				if err := saveSnapshot(app, year, computed[i], true); err != nil {
					return nil, err
				}
			}
			out[i].Status = "locked"
		}
	}
	return out, nil
}

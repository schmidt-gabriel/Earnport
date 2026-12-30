package migrations

import (
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

// Of a quarter stored twice only the one updated last stays, and it cannot happen again.
func TestTaxPeriodUniqueMigration(t *testing.T) {
	const file = "1752160000_tax_period_unique.go"
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	runner := core.NewMigrationsRunner(app, core.AppMigrations)
	// Undoes the migration, along with any newer one stacked on top of it.
	revert := func() {
		t.Helper()
		for {
			reverted, err := runner.Down(1)
			if err != nil {
				t.Fatal(err)
			}
			if len(reverted) == 0 {
				t.Fatal("the migration was not applied")
			}
			if reverted[0] == file {
				return
			}
		}
	}
	revert()

	period := func(year, quarter int, total float64, locked bool, updated string) string {
		r := newRecord(t, app, "tax_periods", map[string]any{"year": year, "quarter": quarter, "total": total, "locked": locked})
		if _, err := app.DB().Update("tax_periods", dbx.Params{"updated": updated + " 12:00:00.000Z"}, dbx.HashExp{"id": r.Id}).Execute(); err != nil {
			t.Fatal(err)
		}
		return r.Id
	}
	period(2025, 1, 10, true, "2025-04-30")
	reopened := period(2025, 1, 11, false, "2025-05-02")
	period(2025, 1, 12, true, "2025-04-30")
	alone := period(2025, 2, 13, true, "2025-07-31")
	nextYear := period(2026, 1, 14, true, "2026-04-30")

	if _, err := runner.Up(); err != nil {
		t.Fatal(err)
	}
	kept, err := app.FindAllRecords("tax_periods")
	if err != nil {
		t.Fatal(err)
	}
	totals := map[string]float64{}
	for _, r := range kept {
		totals[r.Id] = r.GetFloat("total")
	}
	if len(totals) != 3 || totals[reopened] != 11 || totals[alone] != 13 || totals[nextYear] != 14 {
		t.Errorf("kept %v", totals)
	}

	again := func() error {
		r := core.NewRecord(kept[0].Collection())
		r.Load(map[string]any{"year": 2025, "quarter": 2})
		return app.Save(r)
	}
	if again() == nil {
		t.Error("a second snapshot of a quarter was accepted")
	}
	revert()
	if err := again(); err != nil {
		t.Errorf("after the down migration: %v", err)
	}
}

package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The rates already typed stay, up and down, with no date made up for them.
func TestReferenceRatesMigration(t *testing.T) {
	const file = "1752190000_reference_rates.go"
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	runner := core.NewMigrationsRunner(app, core.AppMigrations)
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
	settings := newRecord(t, app, "settings_invest", map[string]any{
		"cdi_rate": 14.9, "ipca_rate": 4.5, "ipca_rate_set": true, "selic_rate": 15, "selic_rate_set": true, "card_due_day": 5,
	})
	check := func(when string, hasFields bool) {
		t.Helper()
		r, err := app.FindRecordById("settings_invest", settings.Id)
		if err != nil {
			t.Fatal(err)
		}
		for _, f := range settings.Collection().Fields {
			if name := f.GetName(); r.GetString(name) != settings.GetString(name) {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), settings.GetString(name))
			}
		}
		for _, f := range referenceRateFields() {
			name := f.GetName()
			if got := r.Collection().Fields.GetByName(name) != nil; got != hasFields {
				t.Errorf("%s: %s present = %v", when, name, got)
			}
			if v := r.GetString(name); hasFields && v != "" && v != "0" {
				t.Errorf("%s: %s = %q", when, name, v)
			}
		}
	}
	check("before", false)
	if _, err := runner.Up(); err != nil {
		t.Fatal(err)
	}
	check("up", true)
	revert()
	check("down", false)
}

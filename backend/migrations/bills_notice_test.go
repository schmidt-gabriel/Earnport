package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The settings already there get the notice on, and everything else in them stays,
// `updated` included, both ways.
func TestBillsNoticeMigration(t *testing.T) {
	const file = "1752200000_bills_notice.go"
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

	settings := newRecord(t, app, "settings_invest", map[string]any{
		"cdi_rate": 14.9, "card_due_day": 5, "notification_webhook_url": "https://example.com/hook",
		"pending_notice": "off", "pending_notice_side": "pj", "app_url": "https://app.example.com",
	})
	var names []string
	for _, f := range settings.Collection().Fields {
		names = append(names, f.GetName())
	}
	check := func(when string, hasField bool) {
		t.Helper()
		r, err := app.FindRecordById("settings_invest", settings.Id)
		if err != nil {
			t.Fatal(err)
		}
		if got := r.Collection().Fields.GetByName("bills_notice") != nil; got != hasField {
			t.Errorf("%s: field present = %v", when, got)
		}
		if hasField && r.GetString("bills_notice") != "on" {
			t.Errorf("%s: bills_notice = %q", when, r.GetString("bills_notice"))
		}
		for _, name := range names {
			if r.GetString(name) != settings.GetString(name) {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), settings.GetString(name))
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

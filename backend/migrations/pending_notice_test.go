package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The settings already there get the notice on, and everything else in them stays,
// `updated` included.
func TestPendingNoticeMigration(t *testing.T) {
	const file = "1752150000_pending_notice.go"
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
		"cdi_rate": 14.9, "ipca_rate": 4.5, "ipca_rate_set": true, "card_closing_day": 25, "card_due_day": 5,
		"notification_webhook_url": "https://example.com/hook",
	})
	var names []string
	for _, f := range settings.Collection().Fields {
		names = append(names, f.GetName())
	}
	added := map[string]string{"pending_notice": "on", "pending_notice_side": "both", "app_url": ""}
	check := func(when string, hasFields bool) {
		t.Helper()
		r, err := app.FindRecordById("settings_invest", settings.Id)
		if err != nil {
			t.Fatal(err)
		}
		for name, value := range added {
			if got := r.Collection().Fields.GetByName(name) != nil; got != hasFields {
				t.Errorf("%s: %s present = %v", when, name, got)
			}
			if hasFields && r.GetString(name) != value {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), value)
			}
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

	r, err := app.FindRecordById("settings_invest", settings.Id)
	if err != nil {
		t.Fatal(err)
	}
	for address, valid := range map[string]bool{
		"": true, "https://earnport.example.com": true, "http://192.168.0.10:5173": true,
		"ftp://example.com": false, "example.com": false, "javascript:alert(1)": false, "https://example.com/pj/geral": false,
	} {
		r.Set("app_url", address)
		if err := app.Validate(r); (err == nil) != valid {
			t.Errorf("app_url %q: %v", address, err)
		}
	}
	revert()
	check("down", false)
}

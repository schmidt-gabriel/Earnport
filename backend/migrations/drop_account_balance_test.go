package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The typed balance goes and everything else in the settings stays, `updated` included.
func TestDropAccountBalanceMigration(t *testing.T) {
	const file = "1752140000_drop_account_balance.go"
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
	up := func() {
		t.Helper()
		if _, err := runner.Up(); err != nil {
			t.Fatal(err)
		}
	}
	revert()

	const typedAt = "2026-10-02 11:00:00.000Z"
	settings := newRecord(t, app, "settings_invest", map[string]any{
		"account_balance": 1234.56, "account_balance_at": typedAt,
		"cdi_rate": 14.9, "ipca_rate": 4.5, "ipca_rate_set": true, "selic_rate": 15.0, "selic_rate_set": true,
		"cash_balance": 77.7, "card_closing_day": 25, "card_due_day": 5,
		"notification_webhook_url": "https://example.com/hook",
	})
	// Every field but the ones dropped, so one added later is compared too.
	var names []string
	for _, f := range settings.Collection().Fields {
		if n := f.GetName(); n != "account_balance" && n != "account_balance_at" {
			names = append(names, n)
		}
	}
	check := func(when string, hasFields bool, balance float64, at string) {
		t.Helper()
		r, err := app.FindRecordById("settings_invest", settings.Id)
		if err != nil {
			t.Fatal(err)
		}
		for _, name := range []string{"account_balance", "account_balance_at"} {
			if got := r.Collection().Fields.GetByName(name) != nil; got != hasFields {
				t.Errorf("%s: %s present = %v", when, name, got)
			}
		}
		if r.GetFloat("account_balance") != balance || r.GetString("account_balance_at") != at {
			t.Errorf("%s: balance = %v at %q", when, r.GetFloat("account_balance"), r.GetString("account_balance_at"))
		}
		for _, name := range names {
			if r.GetString(name) != settings.GetString(name) {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), settings.GetString(name))
			}
		}
	}
	check("before", true, 1234.56, typedAt)
	up()
	check("up", false, 0, "")
	revert()
	check("down", true, 0, "")

	// One already gone, as when removed by hand in the admin UI.
	if err := dropField(app, "settings_invest", "account_balance"); err != nil {
		t.Fatal(err)
	}
	up()
	check("up without a field", false, 0, "")
}

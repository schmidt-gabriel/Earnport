package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The field comes and goes without touching what is stored, `updated` included.
func TestBrokerLinkMigration(t *testing.T) {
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
			if reverted[0] == "1752210000_broker_link.go" {
				return
			}
		}
	}
	revert()

	line := newRecord(t, app, "broker_transactions_invest", map[string]any{
		"date": "2026-10-05 12:00:00.000Z", "position": 3, "description": "CREDITO", "amount": 12.34, "balance": 56.78,
	})
	title := newRecord(t, app, "investments_invest", map[string]any{"name": "CDB", "kind": "cdb", "amount": 100})
	check := func(when string, hasField bool) {
		t.Helper()
		r, err := app.FindRecordById("broker_transactions_invest", line.Id)
		if err != nil {
			t.Fatal(err)
		}
		if got := r.Collection().Fields.GetByName("link") != nil; got != hasField {
			t.Errorf("%s: field present = %v", when, got)
		}
		inv, err := app.FindRecordById("investments_invest", title.Id)
		if err != nil {
			t.Fatal(err)
		}
		if got := inv.Collection().Fields.GetByName("credit_elsewhere") != nil; got != hasField {
			t.Errorf("%s: field of the title present = %v", when, got)
		}
		if inv.GetBool("credit_elsewhere") || inv.GetString("updated") != title.GetString("updated") {
			t.Errorf("%s: the title changed", when)
		}
		if r.GetString("link") != "" {
			t.Errorf("%s: the line is tied", when)
		}
		for _, name := range []string{"date", "position", "description", "amount", "balance", "created", "updated"} {
			if r.GetString(name) != line.GetString(name) {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), line.GetString(name))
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

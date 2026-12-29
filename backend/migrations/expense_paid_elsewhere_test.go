package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The field comes and goes without touching what is stored, `updated` included.
func TestExpensePaidElsewhereMigration(t *testing.T) {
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
			if reverted[0] == "1752120000_expense_paid_elsewhere.go" {
				return
			}
		}
	}
	revert()

	expense := newRecord(t, app, "expenses", map[string]any{
		"date": "2026-01-02 12:00:00.000Z", "payee": "Fulano", "category": "Outros", "amount": 12.34, "paid": true,
	})
	check := func(when string, hasField bool) *core.Record {
		t.Helper()
		r, err := app.FindRecordById("expenses", expense.Id)
		if err != nil {
			t.Fatal(err)
		}
		if got := r.Collection().Fields.GetByName("paid_elsewhere") != nil; got != hasField {
			t.Errorf("%s: field present = %v", when, got)
		}
		if r.GetBool("paid_elsewhere") {
			t.Errorf("%s: the expense is marked", when)
		}
		for _, name := range []string{"date", "payee", "category", "amount", "paid", "created", "updated"} {
			if r.GetString(name) != expense.GetString(name) {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), expense.GetString(name))
			}
		}
		return r
	}
	check("before", false)
	if _, err := runner.Up(); err != nil {
		t.Fatal(err)
	}
	check("up", true)
	revert()
	check("down", false)
}

package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// Only the exact name changes, with the rest of each record, `updated` included, as it was.
func TestRenameReformaMigration(t *testing.T) {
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
			if reverted[0] == "1752220000_rename_reforma.go" {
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

	type stored struct {
		record     *core.Record
		field      string
		old, after string
	}
	var all []stored
	add := func(collection, field, old, after string, data map[string]any) {
		t.Helper()
		data[field] = old
		all = append(all, stored{newRecord(t, app, collection, data), field, old, after})
	}
	const day = "2026-10-05 12:00:00.000Z"
	invoice := newRecord(t, app, "card_invoices_invest", map[string]any{"month": "2026-10"})
	for i, c := range [][2]string{{"Reforma", "Obra/Reforma"}, {"reforma", "reforma"}, {"Reforma da casa", "Reforma da casa"}, {"Mercado", "Mercado"}} {
		name := string(rune('A' + i))
		add("card_transactions_invest", "category", c[0], c[1], map[string]any{"invoice": invoice.Id, "date": day, "merchant": name, "amount": 10})
		add("card_rules_invest", "category", c[0], c[1], map[string]any{"merchant": name})
		add("account_transactions_invest", "category", c[0], c[1], map[string]any{"date": day, "description": name, "amount": -10, "balance": 1})
		add("account_rules_invest", "category", c[0], c[1], map[string]any{"party": "out:" + name})
		add("recurring_rules_invest", "key", "category:"+c[0], "category:"+c[1], map[string]any{"mark": "repeat"})
	}
	add("recurring_rules_invest", "key", "name:Reforma", "name:Reforma", map[string]any{"mark": "once"})
	add("expenses", "category", "Reforma", "Reforma", map[string]any{"date": day, "payee": "Fulano", "amount": 10})

	check := func(when string, renamed bool) {
		t.Helper()
		for _, s := range all {
			r, err := app.FindRecordById(s.record.Collection().Name, s.record.Id)
			if err != nil {
				t.Fatalf("%s: %v", when, err)
			}
			want := s.old
			if renamed {
				want = s.after
			}
			for _, f := range r.Collection().Fields {
				name := f.GetName()
				expected := s.record.GetString(name)
				if name == s.field {
					expected = want
				}
				if got := r.GetString(name); got != expected {
					t.Errorf("%s: %s.%s = %q, want %q", when, r.Collection().Name, name, got, expected)
				}
			}
		}
	}
	check("before", false)
	up()
	check("up", true)
	revert()
	check("down", false)

	// A rule already under the new name is not run over, and nothing is lost.
	both := newRecord(t, app, "recurring_rules_invest", map[string]any{"key": "category:Obra/Reforma", "mark": "once"})
	up()
	if r, err := app.FindRecordById("recurring_rules_invest", both.Id); err != nil || r.GetString("mark") != "once" {
		t.Errorf("the newer rule changed: %v %v", r, err)
	}
	if _, err := app.FindFirstRecordByData("recurring_rules_invest", "key", "category:Reforma"); err != nil {
		t.Errorf("the older rule is gone: %v", err)
	}
}

package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The field goes and everything else in the settings stays, `updated` included.
func TestDropCNPJMigration(t *testing.T) {
	const file = "1752130000_drop_cnpj.go"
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

	values := map[string]any{
		"company_name": "Empresa Exemplo LTDA", "cnpj": "00.000.000/0001-00",
		"irpj_presumption_reduced": 0.11, "irpj_presumption_standard": 0.22, "irpj_reduced_annual_limit": 1234.5,
		"irpj_rate": 0.13, "irpj_adicional_rate": 0.14, "irpj_adicional_threshold": 5678.9,
		"csll_presumption": 0.33, "csll_rate": 0.08, "inss_monthly": 712.33,
		"dollar_rate": 5.4321, "dollar_rate_at": "2026-03-31 12:00:00.000Z",
	}
	settings := newRecord(t, app, "settings", values)
	// Every field but the one dropped, so one added later is compared too.
	var names []string
	for _, f := range settings.Collection().Fields {
		if f.GetName() != "cnpj" {
			names = append(names, f.GetName())
		}
	}
	check := func(when string, hasField bool, cnpj string) {
		t.Helper()
		r, err := app.FindRecordById("settings", settings.Id)
		if err != nil {
			t.Fatal(err)
		}
		if got := r.Collection().Fields.GetByName("cnpj") != nil; got != hasField {
			t.Errorf("%s: field present = %v", when, got)
		}
		if got := r.GetString("cnpj"); got != cnpj {
			t.Errorf("%s: cnpj = %q, want %q", when, got, cnpj)
		}
		for _, name := range names {
			if r.GetString(name) != settings.GetString(name) {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), settings.GetString(name))
			}
		}
	}
	check("before", true, "00.000.000/0001-00")
	up()
	check("up", false, "")
	revert()
	check("down", true, "")

	// Already gone, as when removed by hand in the admin UI.
	if err := dropField(app, "settings", "cnpj"); err != nil {
		t.Fatal(err)
	}
	up()
	check("up without the field", false, "")
}

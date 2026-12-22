package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

func newRecord(t *testing.T, app core.App, collection string, data map[string]any) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		t.Fatal(err)
	}
	r := core.NewRecord(col)
	for k, v := range data {
		r.Set(k, v)
	}
	if err := app.Save(r); err != nil {
		t.Fatal(err)
	}
	return r
}

// revertPlatformRelation undoes the platform relation migration, along with any
// newer one stacked on top of it.
func revertPlatformRelation(t *testing.T, runner *core.MigrationsRunner) {
	t.Helper()
	for {
		reverted, err := runner.Down(1)
		if err != nil {
			t.Fatal(err)
		}
		if len(reverted) == 0 {
			t.Fatal("the platform relation migration was not applied")
		}
		if reverted[0] == "1752040000_platform_relation.go" {
			return
		}
	}
}

// Records written while the platform was free text come out of the migration
// pointing at the platform of the same name; a name missing from the list
// becomes an inactive platform, and an empty client default stays empty.
func TestPlatformRelationMigration(t *testing.T) {
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}

	runner := core.NewMigrationsRunner(app, core.AppMigrations)
	revertPlatformRelation(t, runner)

	deel := newRecord(t, app, "platforms", map[string]any{"name": "Deel", "active": true})
	client := newRecord(t, app, "clients", map[string]any{"name": "Acme", "default_platform": "Deel"})
	noDefault := newRecord(t, app, "clients", map[string]any{"name": "Solo"})
	rem := newRecord(t, app, "remittances", map[string]any{
		"client": client.Id, "platform": "Deel", "amount_usd": 100, "pay_day": "2026-12-01 12:00:00.000Z",
	})
	imp := newRecord(t, app, "imports", map[string]any{
		"platform": "Higlobal", "amount_usd": 100, "convert_day": "2026-12-01 12:00:00.000Z", "rate": 5, "amount_brl": 500,
	})

	if _, err := runner.Up(); err != nil {
		t.Fatal(err)
	}

	higlobal, err := app.FindFirstRecordByData("platforms", "name", "Higlobal")
	if err != nil {
		t.Fatalf("missing platform was not created: %v", err)
	}
	if higlobal.GetBool("active") {
		t.Error("a platform created by the migration should be inactive")
	}

	checks := []struct {
		collection, id, field, want string
	}{
		{"clients", client.Id, "default_platform", deel.Id},
		{"clients", noDefault.Id, "default_platform", ""},
		{"remittances", rem.Id, "platform", deel.Id},
		{"imports", imp.Id, "platform", higlobal.Id},
	}
	for _, c := range checks {
		r, err := app.FindRecordById(c.collection, c.id)
		if err != nil {
			t.Fatal(err)
		}
		if got := r.GetString(c.field); got != c.want {
			t.Errorf("%s.%s = %q, want %q", c.collection, c.field, got, c.want)
		}
	}

	// A platform still referenced by a remittance or import cannot be deleted.
	if err := app.Delete(deel); err == nil {
		t.Error("deleting a platform in use should fail")
	}

	// Down brings the names back.
	revertPlatformRelation(t, runner)
	r, err := app.FindRecordById("imports", imp.Id)
	if err != nil {
		t.Fatal(err)
	}
	if got := r.GetString("platform"); got != "Higlobal" {
		t.Errorf("after down, imports.platform = %q, want Higlobal", got)
	}
}

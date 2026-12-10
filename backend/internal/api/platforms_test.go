package api

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

func saveRecord(t *testing.T, app core.App, collection string, data map[string]any) *core.Record {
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

func TestPlatformRenameUpdatesReferences(t *testing.T) {
	app := newTestApp(t)
	bindPlatformRename(app)

	platform := saveRecord(t, app, "platforms", map[string]any{"name": "Higlobal", "active": true})
	client := saveRecord(t, app, "clients", map[string]any{"name": "Acme", "default_platform": "Higlobal"})
	other := saveRecord(t, app, "clients", map[string]any{"name": "Other", "default_platform": "Wise"})
	rem := saveRecord(t, app, "remittances", map[string]any{
		"client": client.Id, "platform": "Higlobal", "amount_usd": 100, "pay_day": "2026-12-01 12:00:00.000Z",
	})
	imp := saveRecord(t, app, "imports", map[string]any{
		"platform": "Higlobal", "amount_usd": 100, "convert_day": "2026-12-01 12:00:00.000Z", "rate": 5, "amount_brl": 500,
	})

	platform.Set("name", "Higlobe")
	if err := app.Save(platform); err != nil {
		t.Fatal(err)
	}

	checks := []struct {
		collection, id, field, want string
	}{
		{"clients", client.Id, "default_platform", "Higlobe"},
		{"clients", other.Id, "default_platform", "Wise"},
		{"remittances", rem.Id, "platform", "Higlobe"},
		{"imports", imp.Id, "platform", "Higlobe"},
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
}

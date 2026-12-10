package api

import (
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

func TestCSVWritesRelationNames(t *testing.T) {
	app := newTestApp(t)
	save := func(collection string, data map[string]any) *core.Record {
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
	deel := save("platforms", map[string]any{"name": "Deel", "active": true})
	client := save("clients", map[string]any{"name": "Acme", "default_platform": deel.Id})
	save("remittances", map[string]any{
		"client": client.Id, "platform": deel.Id, "amount_usd": 100, "pay_day": "2026-12-01 12:00:00.000Z",
	})

	out, err := collectionToCSV(app, "remittances")
	if err != nil {
		t.Fatal(err)
	}
	csv := string(out)
	if !strings.Contains(csv, "Deel") || !strings.Contains(csv, "Acme") {
		t.Errorf("CSV should name the platform and client:\n%s", csv)
	}
	if strings.Contains(csv, deel.Id) || strings.Contains(csv, client.Id) {
		t.Errorf("CSV should not carry relation ids:\n%s", csv)
	}
}

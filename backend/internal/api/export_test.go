package api

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// A backup from before `settings.cnpj` was dropped still loads, without it.
func TestImportIgnoresDroppedCNPJ(t *testing.T) {
	const backup = `{"settings": [{"id": "oldsettings0001", "company_name": "Empresa Exemplo LTDA",
		"cnpj": "00.000.000/0001-00", "irpj_rate": 0.13, "inss_monthly": 712.33}]}`
	for _, mode := range []string{"overwrite", "append"} {
		t.Run(mode, func(t *testing.T) {
			app := newTestApp(t)
			load := func() {
				t.Helper()
				res := httptest.NewRecorder()
				re := &core.RequestEvent{App: app}
				re.Request = httptest.NewRequest("POST", "/api/import/backup?mode="+mode, strings.NewReader(completeBackup(backup)))
				re.Response = res
				if err := importBackup(app, re); err != nil {
					t.Fatal(err)
				}
				if res.Code != 200 {
					t.Fatalf("status %d: %s", res.Code, res.Body)
				}
			}
			load()
			load() // over what is already there

			records, err := app.FindAllRecords("settings")
			if err != nil {
				t.Fatal(err)
			}
			if len(records) != 1 {
				t.Fatalf("%d settings records, want 1", len(records))
			}
			r := records[0]
			if r.GetString("company_name") != "Empresa Exemplo LTDA" || r.GetFloat("irpj_rate") != 0.13 || r.GetFloat("inss_monthly") != 712.33 {
				t.Errorf("settings not restored: %v", r.PublicExport())
			}
			// What /api/export/backup and the CSV write.
			json, err := r.MarshalJSON()
			if err != nil {
				t.Fatal(err)
			}
			csv, err := collectionToCSV(app, "settings")
			if err != nil {
				t.Fatal(err)
			}
			for _, out := range []string{string(json), string(csv)} {
				if strings.Contains(out, "cnpj") || strings.Contains(out, "00.000.000") {
					t.Errorf("the number is still exported: %s", out)
				}
			}
		})
	}
}

// A backup from before the typed account balance was dropped still loads, without it.
func TestImportIgnoresDroppedAccountBalance(t *testing.T) {
	const backup = `{"settings_invest": [{"id": "oldsettings0001", "cdi_rate": 14.9, "card_due_day": 5,
		"account_balance": 1234.56, "account_balance_at": "2026-10-02 11:00:00.000Z"}]}`
	for _, mode := range []string{"overwrite", "append"} {
		t.Run(mode, func(t *testing.T) {
			app := newTestApp(t)
			for range 2 { // the second time over what is already there
				re := &core.RequestEvent{App: app}
				re.Request = httptest.NewRequest("POST", "/api/import/backup?mode="+mode, strings.NewReader(completeBackup(backup)))
				re.Response = httptest.NewRecorder()
				if err := importBackup(app, re); err != nil {
					t.Fatal(err)
				}
			}
			r, err := app.FindRecordById("settings_invest", "oldsettings0001")
			if err != nil {
				t.Fatal(err)
			}
			if r.GetFloat("cdi_rate") != 14.9 || r.GetInt("card_due_day") != 5 {
				t.Errorf("settings not restored: %v", r.PublicExport())
			}
			json, err := r.MarshalJSON()
			if err != nil {
				t.Fatal(err)
			}
			if strings.Contains(string(json), "account_balance") {
				t.Errorf("the balance is still exported: %s", json)
			}
		})
	}
}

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

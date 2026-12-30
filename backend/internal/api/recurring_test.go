package api

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

// The forecast's rules and the card days come back from a backup, along with when
// a statement was imported: a partial month must not look complete after a restore.
func TestBackupKeepsForecastDataAndImportTime(t *testing.T) {
	app := newTestApp(t)
	const body = `{
		"settings_invest": [{"cdi_rate": 14, "card_closing_day": 25, "card_due_day": 5}],
		"recurring_rules_invest": [{"key": "category:Mercado", "mark": "once", "created": "2026-01-02 03:04:05.000Z"}],
		"account_transactions_invest": [
			{"date": "2026-11-18 10:00:00.000Z", "description": "A", "amount": -1, "created": "2026-11-18 12:00:00.000Z"},
			{"date": "2026-11-18 11:00:00.000Z", "description": "B", "amount": -1}
		]
	}`
	re := new(core.RequestEvent)
	re.Request = httptest.NewRequest("POST", "/api/import/backup?mode=overwrite", strings.NewReader(completeBackup(body)))
	re.Response = httptest.NewRecorder()
	if err := importBackup(app, re); err != nil {
		t.Fatal(err)
	}

	settings, err := app.FindFirstRecordByFilter("settings_invest", "id != ''")
	if err != nil || settings.GetInt("card_closing_day") != 25 || settings.GetInt("card_due_day") != 5 {
		t.Errorf("card days not restored: %v %v", settings, err)
	}
	a, err := app.FindFirstRecordByData("account_transactions_invest", "description", "A")
	if err != nil || a.GetString("created") != "2026-11-18 12:00:00.000Z" {
		t.Errorf("import time not kept: %v %v", a, err)
	}
	// A backup without the date falls back to now.
	b, err := app.FindFirstRecordByData("account_transactions_invest", "description", "B")
	if err != nil || b.GetDateTime("created").IsZero() {
		t.Errorf("import time missing: %v %v", b, err)
	}
}

func TestRecurringRulesAndCardDaysAreValidated(t *testing.T) {
	app := newTestApp(t)
	save := func(collection string, data map[string]any) error {
		col, err := app.FindCollectionByNameOrId(collection)
		if err != nil {
			t.Fatal(err)
		}
		r := core.NewRecord(col)
		for k, v := range data {
			r.Set(k, v)
		}
		return app.Save(r)
	}
	if err := save("recurring_rules_invest", map[string]any{"key": "name:A", "mark": "repeat"}); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []map[string]any{
		{"key": "name:A", "mark": "once"}, // one rule per key
		{"key": "name:B", "mark": "sometimes"},
		{"key": "", "mark": "once"},
	} {
		if save("recurring_rules_invest", bad) == nil {
			t.Errorf("accepted rule %v", bad)
		}
	}
	for _, day := range []any{-1, 32, 1.5} {
		if save("settings_invest", map[string]any{"cdi_rate": 14, "card_closing_day": day}) == nil {
			t.Errorf("accepted closing day %v", day)
		}
	}
}

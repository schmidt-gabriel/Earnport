package api

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"maps"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
)

// The mark is set by hand on one expense: the automatic routines and a backup keep
// it, and the expense a recurring service posts never starts with it.
func TestExpenseKeepsPaidElsewhere(t *testing.T) {
	app := newTestApp(t)
	save := func(collection string, data map[string]any) *core.Record {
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
	marked := func(id string) bool {
		t.Helper()
		r, err := app.FindRecordById("expenses", id)
		if err != nil {
			t.Fatal(err)
		}
		return r.GetBool("paid_elsewhere")
	}

	now := time.Now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, time.UTC)
	// Last month's expense of the service, marked, and one the routine pays today.
	past := save("expenses", map[string]any{
		"date": time.Date(now.Year(), now.Month()-1, 1, 12, 0, 0, 0, time.UTC), "payee": "Serviço A",
		"category": "Outros", "amount": 10, "paid": true, "paid_elsewhere": true,
	})
	due := save("expenses", map[string]any{
		"date": today, "payee": "Conta B", "category": "Outros", "amount": 20,
		"payment_type": "auto", "scheduled": true, "paid_elsewhere": true,
	})
	plain := save("expenses", map[string]any{"date": today, "payee": "Conta C", "category": "Outros", "amount": 30})
	save("recurring_services", map[string]any{
		"name": "Serviço A", "exp_day": 1, "default_amount": 10, "payment_type": "auto",
	})

	if n, err := autoPayScheduledAutoExpenses(app, time.Now()); err != nil || n != 1 {
		t.Fatalf("auto paid %d: %v", n, err)
	}
	if n, _, err := autoRegisterAutoServices(app, time.Now()); err != nil || n != 1 {
		t.Fatalf("auto registered %d: %v", n, err)
	}
	posted, err := app.FindFirstRecordByFilter("expenses", "payee = 'Serviço A' && id != {:id}", map[string]any{"id": past.Id})
	if err != nil {
		t.Fatal(err)
	}

	check := func(when string) {
		t.Helper()
		for id, want := range map[string]bool{past.Id: true, due.Id: true, plain.Id: false, posted.Id: false} {
			if marked(id) != want {
				t.Errorf("%s: mark of %s = %v, want %v", when, id, !want, want)
			}
		}
	}
	check("after the routines")

	records, err := app.FindAllRecords("expenses")
	if err != nil {
		t.Fatal(err)
	}
	dump, err := json.Marshal(map[string]any{"expenses": records})
	if err != nil {
		t.Fatal(err)
	}
	restore := func(body string) {
		t.Helper()
		re := new(core.RequestEvent)
		re.Request = httptest.NewRequest("POST", "/api/import/backup?mode=overwrite", strings.NewReader(completeBackup(body)))
		re.Response = httptest.NewRecorder()
		if err := importBackup(app, re); err != nil {
			t.Fatal(err)
		}
	}
	restore(string(dump))
	check("after a backup")

	out, err := collectionToCSV(app, "expenses")
	if err != nil {
		t.Fatal(err)
	}
	rows, err := csv.NewReader(bytes.NewReader(out)).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	id, mark := slices.Index(rows[0], "id"), slices.Index(rows[0], "paid_elsewhere")
	if id < 0 || mark < 0 {
		t.Fatalf("columns missing from the CSV: %v", rows[0])
	}
	got := map[string]string{}
	for _, row := range rows[1:] {
		got[row[id]] = row[mark]
	}
	want := map[string]string{past.Id: "true", due.Id: "true", plain.Id: "false", posted.Id: "false"}
	if !maps.Equal(got, want) {
		t.Errorf("marks in the CSV = %v, want %v", got, want)
	}

	// A backup from before the field comes back unmarked.
	restore(`{"expenses": [{"id": "` + past.Id + `", "date": "2026-01-02 12:00:00.000Z", "category": "Outros", "amount": 10}]}`)
	if marked(past.Id) {
		t.Error("an older backup should not be marked")
	}
}

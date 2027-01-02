package api

import (
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

// completeBackup adds to a dump the collections every export writes.
func completeBackup(partial string) string {
	var dump map[string]any
	if err := json.Unmarshal([]byte(partial), &dump); err != nil {
		panic(err)
	}
	for _, name := range backupCore {
		if _, ok := dump[name]; !ok {
			dump[name] = []any{}
		}
	}
	out, _ := json.Marshal(dump)
	return string(out)
}

func postBackup(app core.App, mode, body string, out any) error {
	re := &core.RequestEvent{App: app}
	re.Request = httptest.NewRequest("POST", "/api/import/backup?mode="+mode, strings.NewReader(body))
	res := httptest.NewRecorder()
	re.Response = res
	if err := importBackup(app, re); err != nil {
		return err
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(res.Body.Bytes(), out)
}

func mustImport(t *testing.T, app core.App, mode, partial string) importResult {
	t.Helper()
	var r importResult
	if err := postBackup(app, mode, completeBackup(partial), &r); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestImportRefusesWhatIsNotABackup(t *testing.T) {
	app := newTestApp(t)
	mustImport(t, app, "overwrite", `{"platforms": [{"id": "platform0000001", "name": "Deel"}]}`)
	for label, body := range map[string]string{
		"empty object":         `{}`,
		"null":                 `null`,
		"list":                 `[]`,
		"nothing":              ``,
		"cut short":            completeBackup(`{}`)[:40],
		"another app":          `{"clients": [{"id": "a"}], "invoices": []}`,
		"one missing":          strings.Replace(completeBackup(`{"platforms": [{"name": "X"}]}`), `"imports"`, `"other"`, 1),
		"not lists of records": completeBackup(`{"platforms": "Deel"}`),
		"null record":          completeBackup(`{"platforms": [null]}`),
		"no record":            completeBackup(`{}`),
	} {
		for _, mode := range []string{"preview", "overwrite", "append"} {
			if err := postBackup(app, mode, body, nil); err == nil {
				t.Errorf("%s, %s: accepted", label, mode)
			}
		}
	}
	if countRecords(t, app, "platforms") != 1 || countRecords(t, app, "settings") != 1 {
		t.Error("a refused file changed the data")
	}
}

// Without a Content-Length the limit is only met while reading.
func TestImportTellsAFileTooLarge(t *testing.T) {
	re := &core.RequestEvent{App: newTestApp(t)}
	re.Request = httptest.NewRequest("POST", "/api/import/backup?mode=preview", strings.NewReader(completeBackup(`{"platforms": [{"name": "X"}]}`)))
	re.Request.ContentLength = -1
	re.Response = httptest.NewRecorder()
	limit := apis.BodyLimit(10)
	if err := limit.Func(re); err != nil {
		t.Fatal(err)
	}
	var apiErr *router.ApiError
	if err := importBackup(re.App, re); !errors.As(err, &apiErr) || apiErr.Status != 413 {
		t.Errorf("error = %v", err)
	}
}

// The first export ever written, which had a collection since dropped.
func TestImportTakesOldBackups(t *testing.T) {
	app := newTestApp(t)
	old := completeBackup(`{"platforms": [{"id": "platform0000001", "name": "Deel", "updated": "2026-07-01 10:00:00.000Z"}],
		"clients": null, "other_taxes": [{"id": "tax000000000001", "name": "TFE"}], "empty": []}`)
	var p backupPreview
	if err := postBackup(app, "preview", old, &p); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(p.Ignored, []string{"other_taxes"}) || p.FileDate != "2026-07-01 10:00:00.000Z" || p.StoredDate != "" {
		t.Errorf("preview = %+v", p)
	}
	if len(p.Collections) != len(exportable) || p.Collections[0] != (previewRow{"platforms", "Plataformas", 1, 0, 1}) {
		t.Errorf("rows = %+v", p.Collections)
	}
	if countRecords(t, app, "platforms") != 0 {
		t.Error("the preview stored something")
	}
	if err := postBackup(app, "overwrite", old, nil); err != nil {
		t.Fatal(err)
	}
}

func TestImportCopiesFirstAndKeepsSettings(t *testing.T) {
	app := newTestApp(t)
	first := mustImport(t, app, "overwrite", `{"platforms": [{"id": "platform0000001", "name": "Deel"}]}`)
	if _, err := os.Stat(filepath.Join(app.DataDir(), "backups", first.Copy)); err != nil || first.Copy == "" {
		t.Fatalf("no safety copy: %v", err)
	}
	// The file had no settings: /api/tax/compute needs them all the same.
	for _, name := range []string{"settings", "settings_invest"} {
		if got := countRecords(t, app, name); got != 1 {
			t.Errorf("%s = %d records, want 1", name, got)
		}
	}

	// Without the copy nothing is replaced.
	if err := os.RemoveAll(filepath.Join(app.DataDir(), "backups")); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(app.DataDir(), "backups"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, mode := range []string{"overwrite", "append"} {
		if err := postBackup(app, mode, completeBackup(`{"platforms": [{"id": "platform0000002", "name": "Wise"}]}`), nil); err == nil {
			t.Fatalf("%s without a copy", mode)
		}
	}
	if countRecords(t, app, "platforms") != 1 {
		t.Error("the data was changed")
	}
	if _, err := app.FindRecordById("platforms", "platform0000001"); err != nil {
		t.Error("the data was replaced")
	}
	if status, _ := readCopyStatus(app); len(status.Failures) != 1 || status.Failures[0].Kind != copyImport {
		t.Errorf("failure not told: %+v", status)
	}
}

func TestAppendKeepsWhatIsStored(t *testing.T) {
	app := newTestApp(t)
	mustImport(t, app, "overwrite", `{
		"settings": [{"id": "settings0000001", "irpj_rate": 0.11}],
		"settings_invest": [{"id": "settings0000002", "cdi_rate": 11}],
		"tax_periods": [{"id": "period000000001", "year": 2026, "quarter": 1, "total": 10}],
		"account_rules": [{"id": "rule00000000001", "party": "out:X", "mark": "none"}],
		"fiis_invest": [{"id": "fii000000000001", "ticker": "ABCD11", "quantity": 1, "average_price": 1, "current_price": 1}],
		"fii_dividends_invest": [{"id": "dividend0000001", "fii": "fii000000000001", "payment_date": "2026-03-10 12:00:00.000Z", "amount": 5}],
		"card_invoices_invest": [{"id": "invoice00000001", "month": "2026-01"}, {"id": "invoice00000002", "month": "2026-02"}],
		"card_transactions_invest": [{"id": "purchase0000001", "invoice": "invoice00000001", "date": "2026-01-02 12:00:00.000Z", "merchant": "A", "amount": 1}],
		"account_transactions": [
			{"id": "row000000000001", "date": "2026-01-02 12:00:00.000Z", "description": "P", "amount": -5},
			{"id": "row000000000002", "date": "2026-01-02 12:00:00.000Z", "description": "Q", "amount": -7, "link": "none"}]}`)

	// Another copy of the same data: most of it under other ids, as after a reimport.
	const again = `{
		"settings": [{"id": "settings0000009", "irpj_rate": 0.22}],
		"settings_invest": [{"id": "settings0000008", "cdi_rate": 22}],
		"tax_periods": [{"id": "period000000009", "year": 2026, "quarter": 1}, {"id": "period000000008", "year": 2026, "quarter": 2}],
		"account_rules": [{"id": "rule00000000009", "party": "out:X", "mark": "personal"}, {"id": "rule00000000008", "party": "out:Y", "mark": "none"}],
		"fiis_invest": [{"id": "fii000000000009", "ticker": "ABCD11"}],
		"fii_dividends_invest": [
			{"id": "dividend0000009", "fii": "fii000000000009", "payment_date": "2026-03-10 12:00:00.000Z", "amount": 5},
			{"id": "dividend0000008", "fii": "fii000000000009", "payment_date": "2026-04-10 12:00:00.000Z", "amount": 5}],
		"card_invoices_invest": [{"id": "invoice00000009", "month": "2026-01"}, {"id": "invoice00000008", "month": "2026-02"}],
		"card_transactions_invest": [
			{"id": "purchase0000009", "invoice": "invoice00000009", "date": "2026-01-02 12:00:00.000Z", "merchant": "A", "amount": 1},
			{"id": "purchase0000008", "invoice": "invoice00000008", "date": "2026-02-02 12:00:00.000Z", "merchant": "B", "amount": 2}],
		"account_transactions": [
			{"id": "row000000000009", "date": "2026-01-02 12:00:00.000Z", "description": "P", "amount": -5},
			{"id": "row000000000008", "date": "2026-01-02 12:00:00.000Z", "description": "Q", "amount": -7},
			{"id": "row000000000002", "date": "2026-01-02 12:00:00.000Z", "description": "Q", "amount": -7}]}`
	var p backupPreview
	if err := postBackup(app, "preview", completeBackup(again), &p); err != nil {
		t.Fatal(err)
	}
	if countRecords(t, app, "account_transactions") != 2 || countRecords(t, app, "tax_periods") != 1 {
		t.Error("the preview stored something")
	}
	r := mustImport(t, app, "append", again)
	for _, row := range p.Collections {
		if row.Adds != r.Imported[row.Name] {
			t.Errorf("%s: told %d, added %d", row.Name, row.Adds, r.Imported[row.Name])
		}
	}

	for name, want := range map[string]int{
		"settings": 1, "settings_invest": 1, "tax_periods": 2, "account_rules": 2, "fiis_invest": 1,
		"fii_dividends_invest": 2, "card_invoices_invest": 2, "card_transactions_invest": 2,
		"account_transactions": 3, // P is the same, one Q is stored and the other is not
	} {
		if got := countRecords(t, app, name); got != want {
			t.Errorf("%s = %d records, want %d", name, got, want)
		}
	}
	for path, want := range map[string]float64{"settings/irpj_rate": 0.11, "settings_invest/cdi_rate": 11} {
		name, field, _ := strings.Cut(path, "/")
		records, _ := app.FindAllRecords(name)
		if got := records[0].GetFloat(field); got != want {
			t.Errorf("%s = %v, want the stored %v", path, got, want)
		}
	}
	if rule, _ := app.FindFirstRecordByData("account_rules", "party", "out:X"); rule.GetString("mark") != "none" {
		t.Error("the stored rule was changed")
	}
	// What came under another id hangs from the stored record.
	if p, err := app.FindRecordById("card_transactions_invest", "purchase0000008"); err != nil || p.GetString("invoice") != "invoice00000002" {
		t.Errorf("purchase = %v, %v", p, err)
	}
	if r.Imported["account_transactions"] != 1 || r.Kept["account_transactions"] != 2 || r.Copy == "" {
		t.Errorf("result = %+v", r)
	}
}

func TestImportTellsWhyInPortuguese(t *testing.T) {
	app := newTestApp(t)
	// As before platforms became relations.
	old := completeBackup(`{"clients": [{"name": "Acme", "default_platform": "Deel"}]}`)
	var p backupPreview
	if err := postBackup(app, "preview", old, &p); err != nil || !strings.HasPrefix(p.AppendError, "Clientes, registro 1") {
		t.Errorf("preview = %+v, %v", p, err)
	}
	err := postBackup(app, "append", old, nil)
	if err == nil || !strings.Contains(err.Error(), "Clientes, registro 1: plataforma: aponta para um registro que não existe") {
		t.Errorf("error = %v", err)
	}
}

// What a migration adds has to reach the export, and its unique keys the append.
func TestEveryCollectionIsExported(t *testing.T) {
	app := newTestApp(t)
	collections, err := app.FindAllCollections(core.CollectionTypeBase)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range collections {
		if c.System || c.Name == "notifications_invest" { // only a log of what was sent
			continue
		}
		if !slices.ContainsFunc(exportable, func(e exportCollection) bool { return e.Name == c.Name && e.Label != "" }) {
			t.Errorf("%s is not exported", c.Name)
		}
		for _, index := range c.Indexes {
			if strings.Contains(index, "UNIQUE") && uniqueKeys[c.Name] == nil {
				t.Errorf("%s has a unique index and no key in uniqueKeys", c.Name)
			}
		}
	}
}

// A backup from before the category "Reforma" was renamed, in both ways of importing.
func TestImportRenamesTheOldCategory(t *testing.T) {
	app := newTestApp(t)
	const old = `{
		"expenses": [{"id": "expense00000001", "date": "2026-10-05 12:00:00.000Z", "category": "Reforma", "amount": 10}],
		"card_invoices_invest": [{"id": "invoice00000001", "month": "2026-10"}],
		"card_transactions_invest": [{"id": "purchase0000001", "invoice": "invoice00000001", "date": "2026-10-05 12:00:00.000Z", "merchant": "LOJA A", "amount": 10, "category": "Reforma"}],
		"card_rules_invest": [{"id": "cardrule0000001", "merchant": "LOJA A", "category": "Reforma"}, {"id": "cardrule0000002", "merchant": "LOJA B", "category": "reforma"}],
		"account_transactions_invest": [{"id": "transaction0001", "date": "2026-10-05 12:00:00.000Z", "description": "FULANO", "amount": -10, "category": "Reforma"}],
		"account_rules_invest": [{"id": "accountrule0001", "party": "out:FULANO", "category": "Reforma"}],
		"recurring_rules_invest": [{"id": "recurring000001", "key": "category:Reforma", "mark": "repeat"}]
	}`
	check := func(when string) {
		t.Helper()
		for _, want := range [][4]string{
			{"expenses", "expense00000001", "category", "Reforma"}, // the company's own
			{"card_transactions_invest", "purchase0000001", "category", "Obra/Reforma"},
			{"card_rules_invest", "cardrule0000001", "category", "Obra/Reforma"},
			{"card_rules_invest", "cardrule0000002", "category", "reforma"},
			{"account_transactions_invest", "transaction0001", "category", "Obra/Reforma"},
			{"account_rules_invest", "accountrule0001", "category", "Obra/Reforma"},
			{"recurring_rules_invest", "recurring000001", "key", "category:Obra/Reforma"},
		} {
			r, err := app.FindRecordById(want[0], want[1])
			if err != nil {
				t.Fatalf("%s: %s: %v", when, want[0], err)
			}
			if got := r.GetString(want[2]); got != want[3] {
				t.Errorf("%s: %s = %q, want %q", when, want[0], got, want[3])
			}
		}
	}
	mustImport(t, app, "overwrite", old)
	check("overwrite")
	// The rule of the file is the stored one, under another id.
	result := mustImport(t, app, "append", `{"recurring_rules_invest": [{"id": "recurring000002", "key": "category:Reforma", "mark": "once"}]}`)
	if result.Kept["recurring_rules_invest"] != 1 || countRecords(t, app, "recurring_rules_invest") != 1 {
		t.Errorf("append = %+v", result)
	}
	check("append")
	// Both names in the file: the key is unique, so the older one stays as it is.
	mustImport(t, app, "overwrite", `{"recurring_rules_invest": [{"key": "category:Reforma", "mark": "once"}, {"key": "category:Obra/Reforma", "mark": "once"}]}`)
	if got := countRecords(t, app, "recurring_rules_invest"); got != 2 {
		t.Errorf("rules = %d, want 2", got)
	}
}

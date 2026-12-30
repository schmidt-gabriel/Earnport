package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
)

func countRecords(t *testing.T, app core.App, collection string) int {
	t.Helper()
	records, err := app.FindAllRecords(collection)
	if err != nil {
		t.Fatal(err)
	}
	return len(records)
}

func TestReplaceCardInvoice(t *testing.T) {
	app := newTestApp(t)
	row := func(merchant string, amount float64) cardTransaction {
		return cardTransaction{Date: "2026-12-01 12:00:00.000Z", Merchant: merchant, Amount: amount}
	}

	first, err := replaceCardInvoice(app, cardImport{"2027-01", []cardTransaction{row("A", 10), row("A", 10), row("B", -5)}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := replaceCardInvoice(app, cardImport{"2027-02", []cardTransaction{row("C", 7)}}); err != nil {
		t.Fatal(err)
	}
	if got := countRecords(t, app, "card_transactions_invest"); got != 4 {
		t.Fatalf("transactions = %d, want 4 (equal rows are separate purchases)", got)
	}

	// Importing the month again replaces only that month.
	again, err := replaceCardInvoice(app, cardImport{"2027-01", []cardTransaction{row("D", 1)}})
	if err != nil {
		t.Fatal(err)
	}
	if again != first {
		t.Errorf("invoice id changed on reimport: %s -> %s", first, again)
	}
	if got := countRecords(t, app, "card_transactions_invest"); got != 2 {
		t.Errorf("transactions after reimport = %d, want 2", got)
	}

	// A bad row rolls everything back.
	if _, err := replaceCardInvoice(app, cardImport{"2027-01", []cardTransaction{row("E", 1), row("", 1)}}); err == nil {
		t.Error("a transaction without merchant should fail")
	}
	if _, err := app.FindFirstRecordByData("card_transactions_invest", "merchant", "D"); err != nil {
		t.Errorf("previous import should survive a failed one: %v", err)
	}
	if _, err := replaceCardInvoice(app, cardImport{"2027-13", []cardTransaction{row("F", 1)}}); err == nil {
		t.Error("an invalid month should fail")
	}
	if got := countRecords(t, app, "card_invoices_invest"); got != 2 {
		t.Errorf("invoices = %d, want 2", got)
	}
}

// The mark is set by hand, so neither importing the month again nor going
// through a backup may lose it.
func TestInvoiceKeepsPaidElsewhere(t *testing.T) {
	app := newTestApp(t)
	in := cardImport{"2027-01", []cardTransaction{{Date: "2026-12-01 12:00:00.000Z", Merchant: "A", Amount: 10}}}
	id, err := replaceCardInvoice(app, in)
	if err != nil {
		t.Fatal(err)
	}
	find := func() *core.Record {
		t.Helper()
		r, err := app.FindRecordById("card_invoices_invest", id)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	invoice := find()
	if invoice.GetBool("paid_elsewhere") {
		t.Error("a new invoice should not be marked")
	}
	invoice.Set("paid_elsewhere", true)
	if err := app.Save(invoice); err != nil {
		t.Fatal(err)
	}

	if _, err := replaceCardInvoice(app, in); err != nil {
		t.Fatal(err)
	}
	if !find().GetBool("paid_elsewhere") {
		t.Error("mark lost when importing the month again")
	}

	dump, err := json.Marshal(map[string]any{"card_invoices_invest": []*core.Record{find()}})
	if err != nil {
		t.Fatal(err)
	}
	re := new(core.RequestEvent)
	re.Request = httptest.NewRequest("POST", "/api/import/backup?mode=overwrite", strings.NewReader(completeBackup(string(dump))))
	re.Response = httptest.NewRecorder()
	if err := importBackup(app, re); err != nil {
		t.Fatal(err)
	}
	if !find().GetBool("paid_elsewhere") {
		t.Error("mark lost in the backup")
	}

	csv, err := collectionToCSV(app, "card_invoices_invest")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(csv), "paid_elsewhere") || !strings.Contains(string(csv), "true") {
		t.Errorf("mark missing from the CSV: %s", csv)
	}
}

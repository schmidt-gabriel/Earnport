package api

import (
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

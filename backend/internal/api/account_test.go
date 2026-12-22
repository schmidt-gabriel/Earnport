package api

import (
	"testing"
)

func TestReplaceStatementPeriod(t *testing.T) {
	app := newTestApp(t)
	const name = "account_transactions_invest"
	row := func(date, description string, amount, balance float64) accountTransaction {
		return accountTransaction{Date: date + ".000Z", Description: description, Amount: amount, Balance: balance}
	}
	a := row("2026-10-01 09:00:00", "A", 100, 100)
	b := row("2026-10-02 09:00:00", "B", -10, 90)
	c := row("2026-10-03 09:00:00", "C", -20, 70)
	// Same second and description, told apart by the balance.
	c2 := row("2026-10-03 09:00:00", "C", -20, 50)
	d := row("2026-10-04 09:00:00", "D", 5, 55)

	if err := replaceStatementPeriod(app, name, []accountTransaction{a, b, c, c2}); err != nil {
		t.Fatal(err)
	}
	corrected, err := app.FindFirstRecordByData(name, "description", "B")
	if err != nil {
		t.Fatal(err)
	}
	corrected.Set("category", "Lazer")
	if err := app.Save(corrected); err != nil {
		t.Fatal(err)
	}

	// An overlapping statement adds only what is new and keeps the correction.
	if err := replaceStatementPeriod(app, name, []accountTransaction{b, c, c2, d}); err != nil {
		t.Fatal(err)
	}
	if got := countRecords(t, app, name); got != 5 {
		t.Fatalf("transactions = %d, want 5", got)
	}
	again, err := app.FindFirstRecordByData(name, "description", "B")
	if err != nil {
		t.Fatal(err)
	}
	if got := again.GetString("category"); got != "Lazer" {
		t.Errorf("category after reimport = %q, want Lazer", got)
	}

	// An older statement leaves the later transactions alone.
	if err := replaceStatementPeriod(app, name, []accountTransaction{a, b}); err != nil {
		t.Fatal(err)
	}
	if got := countRecords(t, app, name); got != 5 {
		t.Errorf("transactions after an older statement = %d, want 5", got)
	}

	// Nothing changes when a row is bad.
	for label, bad := range map[string][]accountTransaction{
		"no description": {a, row("2026-10-05 09:00:00", "", 1, 1)},
		"invalid date":   {a, {Date: "soon", Description: "X"}},
		"out of order":   {d, a},
	} {
		if err := replaceStatementPeriod(app, name, bad); err == nil {
			t.Errorf("%s: should fail", label)
		}
	}
	if got := countRecords(t, app, name); got != 5 {
		t.Errorf("transactions after failed imports = %d, want 5", got)
	}

	// The broker's statement is stored apart from the bank's.
	const broker = "broker_transactions_invest"
	for range 2 {
		if err := replaceStatementPeriod(app, broker, []accountTransaction{a, b}); err != nil {
			t.Fatal(err)
		}
	}
	if got := countRecords(t, app, broker); got != 2 {
		t.Errorf("broker transactions = %d, want 2", got)
	}
	if got := countRecords(t, app, name); got != 5 {
		t.Errorf("bank transactions after a broker import = %d, want 5", got)
	}

	// The company's keeps the record chosen by hand.
	const company = "account_transactions"
	a.Balance, b.Balance = 0, 0
	if err := replaceStatementPeriod(app, company, []accountTransaction{a, b}); err != nil {
		t.Fatal(err)
	}
	linked, err := app.FindFirstRecordByData(company, "description", "B")
	if err != nil {
		t.Fatal(err)
	}
	linked.Set("link", "expenses:abc")
	if err := app.Save(linked); err != nil {
		t.Fatal(err)
	}
	if err := replaceStatementPeriod(app, company, []accountTransaction{a, b}); err != nil {
		t.Fatal(err)
	}
	if linked, err = app.FindFirstRecordByData(company, "description", "B"); err != nil {
		t.Fatal(err)
	}
	if got := linked.GetString("link"); got != "expenses:abc" {
		t.Errorf("link after reimport = %q, want expenses:abc", got)
	}
	if got := countRecords(t, app, company); got != 2 {
		t.Errorf("company transactions = %d, want 2", got)
	}
}

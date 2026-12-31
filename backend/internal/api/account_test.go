package api

import (
	"fmt"
	"maps"
	"slices"
	"testing"

	"github.com/pocketbase/pocketbase/core"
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

	if _, err := replaceStatementPeriod(app, name, []accountTransaction{a, b, c, c2}, false); err != nil {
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
	if _, err := replaceStatementPeriod(app, name, []accountTransaction{b, c, c2, d}, false); err != nil {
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
	if _, err := replaceStatementPeriod(app, name, []accountTransaction{a, b}, false); err != nil {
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
		if _, err := replaceStatementPeriod(app, name, bad, false); err == nil {
			t.Errorf("%s: should fail", label)
		}
	}
	if got := countRecords(t, app, name); got != 5 {
		t.Errorf("transactions after failed imports = %d, want 5", got)
	}

	// The broker's statement is stored apart from the bank's.
	const broker = "broker_transactions_invest"
	for range 2 {
		if _, err := replaceStatementPeriod(app, broker, []accountTransaction{a, b}, false); err != nil {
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
	if _, err := replaceStatementPeriod(app, company, []accountTransaction{a, b}, false); err != nil {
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
	if _, err := replaceStatementPeriod(app, company, []accountTransaction{a, b}, false); err != nil {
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

// The rows of the company's and the broker's statements carry only the day.
func TestStatementCutPartwayThroughADay(t *testing.T) {
	type row struct {
		day     int
		name    string
		amount  float64
		balance float64
		mark    string
	}
	const company, broker = "account_transactions", "broker_transactions_invest"
	file := func(rows []row) []accountTransaction {
		out := make([]accountTransaction, len(rows))
		for i, r := range rows {
			out[i] = accountTransaction{fmt.Sprintf("2026-10-%02d 12:00:00.000Z", r.day), r.name, r.amount, r.balance}
		}
		return out
	}
	a, b, c := row{day: 1, name: "A", amount: 10}, row{day: 1, name: "B", amount: -2}, row{day: 1, name: "C", amount: -3}
	d, e := row{day: 2, name: "D", amount: 1}, row{day: 3, name: "E", amount: 1}
	marked := func(r row, mark string) row { r.mark = mark; return r }

	for name, tc := range map[string]struct {
		collection   string
		stored, file []row
		want         []row // as listed, with their marks
		kept, gone   int
	}{
		"the end of the last day is missing": {company,
			[]row{a, marked(b, "none"), marked(c, "personal")}, []row{a, b},
			[]row{a, marked(b, "none"), marked(c, "personal")}, 1, 0},
		"the start of the first day is missing": {company,
			[]row{marked(a, "none"), b, c, d}, []row{c, d, e},
			[]row{marked(a, "none"), b, c, d, e}, 2, 0},
		"the same day comes complete later": {company,
			[]row{a, marked(b, "none")}, []row{a, b, c, d},
			[]row{a, marked(b, "none"), c, d}, 0, 0},
		"a day in between is all there": {company,
			[]row{a, d, marked(row{day: 2, name: "X", amount: 9}, "none"), e}, []row{a, d, e},
			[]row{a, d, e}, 0, 1},
		"equal payments keep one mark each": {company,
			[]row{a, marked(b, "none"), marked(b, "personal"), b, d}, []row{a, b, b, b, d},
			[]row{a, marked(b, "none"), marked(b, "personal"), b, d}, 0, 0},
		"fewer equal payments keep the marked one": {company,
			[]row{a, {day: 2, name: "B", amount: -2}, marked(row{day: 2, name: "B", amount: -2}, "none"), e}, []row{a, {day: 2, name: "B", amount: -2}, e},
			[]row{a, marked(row{day: 2, name: "B", amount: -2}, "none"), e}, 0, 1},
		"one of two equal payments on a cut day": {company,
			[]row{a, b, marked(b, "none")}, []row{a, b},
			[]row{a, b, marked(b, "none")}, 1, 0},
		"a description corrected on the last day": {company,
			[]row{a, marked(b, "none")}, []row{a, {day: 1, name: "B Ltda", amount: -2}},
			[]row{a, marked(row{day: 1, name: "B Ltda", amount: -2}, "none")}, 0, 0},
		"another payee for the same amount is another payment": {company,
			[]row{a, marked(row{1, "Pix enviado - João", -100, 0, ""}, "none"), d}, []row{a, {1, "Pix enviado - Maria", -100, 0, ""}, d},
			[]row{a, marked(row{1, "Pix enviado - João", -100, 0, ""}, "none"), {1, "Pix enviado - Maria", -100, 0, ""}, d}, 1, 0},
		"and is removed from a day in between": {company,
			[]row{a, marked(row{2, "Pix enviado - João", -100, 0, ""}, "none"), e}, []row{a, {2, "Pix enviado - Maria", -100, 0, ""}, e},
			[]row{a, {2, "Pix enviado - Maria", -100, 0, ""}, e}, 0, 1},
		"two of the same amount are never taken as corrected": {company,
			[]row{a, marked(row{2, "Ana", -5, 0, ""}, "none"), marked(row{2, "Bia", -5, 0, ""}, "personal"), e},
			[]row{a, {2, "Bia Silva", -5, 0, ""}, {2, "Ana Silva", -5, 0, ""}, e},
			[]row{a, {2, "Bia Silva", -5, 0, ""}, {2, "Ana Silva", -5, 0, ""}, e}, 0, 2},
		"with a balance another description is a correction": {"account_transactions_invest",
			[]row{{1, "A", 10, 10, ""}, {2, "Joao", -2, 8, "x"}, {3, "E", 1, 9, ""}}, []row{{1, "A", 10, 10, ""}, {2, "Maria", -2, 8, ""}, {3, "E", 1, 9, ""}},
			[]row{{1, "A", 10, 10, ""}, {2, "Maria", -2, 8, "x"}, {3, "E", 1, 9, ""}}, 0, 0},
		"with a balance, the same": {broker,
			[]row{{1, "A", 10, 10, ""}, {1, "B", -2, 8, ""}, {1, "B", -2, 6, ""}}, []row{{1, "A", 10, 10, ""}, {1, "B", -2, 8, ""}},
			[]row{{1, "A", 10, 10, ""}, {1, "B", -2, 8, ""}, {1, "B", -2, 6, ""}}, 1, 0},
		"what was tied to a title comes back with its line": {broker,
			[]row{{1, "A", 10, 10, ""}, {2, "B", 5, 15, "title0000000001"}, {2, "B", -1, 14, "title0000000001"}, {3, "C", 1, 15, "none"}},
			[]row{{1, "A", 10, 10, ""}, {2, "B", 5, 15, ""}, {2, "B", -1, 14, ""}, {3, "C", 1, 15, ""}, {4, "D", 1, 16, ""}},
			[]row{{1, "A", 10, 10, ""}, {2, "B", 5, 15, "title0000000001"}, {2, "B", -1, 14, "title0000000001"}, {3, "C", 1, 15, "none"}, {4, "D", 1, 16, ""}}, 0, 0},
		"and with one that only overlaps it": {broker,
			[]row{{1, "A", 10, 10, "none"}, {2, "B", 5, 15, "title0000000001"}},
			[]row{{2, "B", 5, 15, ""}, {3, "C", 1, 16, ""}},
			[]row{{1, "A", 10, 10, "none"}, {2, "B", 5, 15, "title0000000001"}, {3, "C", 1, 16, ""}}, 0, 0},
		"another part of the last day": {broker,
			[]row{{2, "C", -1, 7, ""}}, []row{{1, "A", 10, 10, ""}, {2, "B", -2, 8, ""}},
			[]row{{1, "A", 10, 10, ""}, {2, "B", -2, 8, ""}, {2, "C", -1, 7, ""}}, 1, 0},
		"another part of the first day": {broker,
			[]row{{1, "A", 10, 10, ""}}, []row{{1, "B", -2, 8, ""}, {2, "C", -1, 7, ""}},
			[]row{{1, "A", 10, 10, ""}, {1, "B", -2, 8, ""}, {2, "C", -1, 7, ""}}, 1, 0},
	} {
		t.Run(name, func(t *testing.T) {
			app := newTestApp(t)
			read := func() []*core.Record {
				records, err := app.FindRecordsByFilter(tc.collection, "", "date,position", 0, 0)
				if err != nil {
					t.Fatal(err)
				}
				return records
			}
			if _, err := replaceStatementPeriod(app, tc.collection, file(tc.stored), false); err != nil {
				t.Fatal(err)
			}
			for i, r := range read() {
				if tc.stored[i].mark != "" {
					r.Set(keptField(tc.collection), tc.stored[i].mark)
					if err := app.Save(r); err != nil {
						t.Fatal(err)
					}
				}
			}
			told, err := replaceStatementPeriod(app, tc.collection, file(tc.file), true)
			if err != nil {
				t.Fatal(err)
			}
			if got := len(read()); got != len(tc.stored) {
				t.Fatalf("the preview left %d rows, want %d", got, len(tc.stored))
			}
			for range 2 { // importing again changes nothing
				done, err := replaceStatementPeriod(app, tc.collection, file(tc.file), false)
				if err != nil {
					t.Fatal(err)
				}
				if len(told.Kept) != tc.kept || len(told.Removed) != tc.gone || len(done.Kept) != tc.kept {
					t.Errorf("told %+v, did %+v", told, done)
				}
				records := read()
				got := make([]row, len(records))
				for i, r := range records {
					got[i] = row{r.GetDateTime("date").Time().Day(), r.GetString("description"), r.GetFloat("amount"), r.GetFloat("balance"), r.GetString(keptField(tc.collection))}
				}
				if !slices.Equal(got, tc.want) {
					t.Errorf("stored %v, want %v", got, tc.want)
				}
			}
		})
	}
}

func TestSameDescription(t *testing.T) {
	for _, same := range [][2]string{
		{"Pix enviado - João", "PIX ENVIADO JOAO"}, {"B", "B Ltda"}, {"Boleto pago - Loja S/A", "Boleto pago - LOJA SA"},
		{"Pix enviado - Maria", "Pix enviado - Maria Souza"},
	} {
		if !sameDescription(same[0], same[1]) || !sameDescription(same[1], same[0]) {
			t.Errorf("%q should be the same", same)
		}
	}
	for _, other := range [][2]string{
		{"Pix enviado - João", "Pix enviado - Maria"}, {"Pix enviado - Maria", "Pix enviado - Mariana"},
		{"Pix enviado - Ana", "Boleto pago - Ana"}, {"-", "A"},
	} {
		if sameDescription(other[0], other[1]) || sameDescription(other[1], other[0]) {
			t.Errorf("%q should not be the same", other)
		}
	}
}

func TestStatementTellsCorrections(t *testing.T) {
	app := newTestApp(t)
	const company = "account_transactions"
	at := func(name string) []accountTransaction {
		return []accountTransaction{{Date: "2026-10-01 12:00:00.000Z", Description: name, Amount: -2}}
	}
	if _, err := replaceStatementPeriod(app, company, at("Loja"), false); err != nil {
		t.Fatal(err)
	}
	c, err := replaceStatementPeriod(app, company, at("Loja Ltda"), true)
	if err != nil {
		t.Fatal(err)
	}
	if c.Added != 0 || c.Updated != 0 || len(c.Corrected) != 1 || c.Corrected[0].Description != "Loja" || c.Corrected[0].To != "Loja Ltda" {
		t.Errorf("change = %+v", c)
	}
}

// The broker's statement comes as a spreadsheet or a CSV, which the frontend turns into the
// same rows (tests/brokerCsv.test.ts), but for a description that lost a character on the way.
func TestBrokerStatementInTwoFormats(t *testing.T) {
	row := func(day, description string, amount, balance float64) accountTransaction {
		return accountTransaction{Date: day + " 12:00:00.000Z", Description: description, Amount: amount, Balance: balance}
	}
	a := row("2026-10-01", "TED RECEBIDA", 1000, 1000)
	// Two equal lines on a day.
	b1 := row("2026-10-02", "CREDITO UM", 50, 1050)
	b2 := row("2026-10-02", "CREDITO UM", 50, 1100)
	c := row("2026-10-03", "JUROS \u2013 DOIS", 5, 1105)
	d := row("2026-10-04", "TAXA", -1, 1104)
	e := row("2026-10-05", "TED ENVIADA", -4, 1100)
	other := c
	other.Description = "JUROS ? DOIS"

	sheet, file := []accountTransaction{a, b1, b2, c, d}, []accountTransaction{b1, b2, other, d, e}
	for name, order := range map[string][2][]accountTransaction{"xlsx then csv": {sheet, file}, "csv then xlsx": {file, sheet}} {
		t.Run(name, func(t *testing.T) {
			app := newTestApp(t)
			const broker = "broker_transactions_invest"
			if _, err := replaceStatementPeriod(app, broker, order[0], false); err != nil {
				t.Fatal(err)
			}
			// Answered: the second of the equal lines, and the one spelled in two ways.
			answers := map[float64]string{1100: "title000000001", 1105: "none"}
			for balance, link := range answers {
				r, err := app.FindFirstRecordByData(broker, "balance", balance)
				if err != nil {
					t.Fatal(err)
				}
				r.Set("link", link)
				if err := app.Save(r); err != nil {
					t.Fatal(err)
				}
			}
			for i, in := range [][]accountTransaction{order[1], order[0], order[1]} {
				change, err := replaceStatementPeriod(app, broker, in, false)
				if err != nil {
					t.Fatal(err)
				}
				if added := map[bool]int{true: 1, false: 0}[i == 0]; change.Added != added || len(change.Removed) != 0 {
					t.Errorf("import %d: added %d, removed %d, want %d and none", i, change.Added, len(change.Removed), added)
				}
				if got := countRecords(t, app, broker); got != 6 {
					t.Errorf("import %d: %d transactions, want 6", i, got)
				}
			}
			records, err := app.FindRecordsByFilter(broker, "link != ''", "", 0, 0)
			if err != nil {
				t.Fatal(err)
			}
			got := map[float64]string{}
			for _, r := range records {
				if r.GetString("date")[:10] != "2026-10-05" {
					got[r.GetFloat("balance")] = r.GetString("link")
				}
			}
			if !maps.Equal(got, answers) {
				t.Errorf("answers = %v, want %v", got, answers)
			}
		})
	}
}

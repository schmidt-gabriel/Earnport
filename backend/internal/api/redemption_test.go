package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
)

func brokerLine(t *testing.T, app core.App, date string, amount, balance float64, link string) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId("broker_transactions_invest")
	if err != nil {
		t.Fatal(err)
	}
	rec := core.NewRecord(col)
	rec.Load(map[string]any{"date": date + " 12:00:00.000Z", "description": "CREDITO", "amount": amount, "balance": balance, "link": link})
	if err := app.Save(rec); err != nil {
		t.Fatal(err)
	}
	return rec
}

// A title the statement shows as redeemed has nothing left to mature. Undoing the link brings its notice back.
func TestRedeemedTitleGetsNoMaturityNotice(t *testing.T) {
	app := newTestApp(t)
	hook := &webhookRecorder{}
	srv := httptest.NewServer(hook)
	defer srv.Close()
	setWebhook(t, app, srv.URL)
	title := addInvestment(t, app, "CDB Banco A", 10000, "2026-10-12 12:00:00.000Z")
	line := brokerLine(t, app, "2026-10-05", 10900, 10900, title.Id)
	today := time.Date(2026, 10, 9, 6, 0, 0, 0, time.Local)

	for _, c := range []struct {
		link string
		want int
	}{{title.Id, 0}, {"none", 1}} {
		line.Set("link", c.link)
		if err := app.Save(line); err != nil {
			t.Fatal(err)
		}
		if sent, err := notifyUpcomingMaturities(app, srv.Client(), today); err != nil || sent != c.want {
			t.Errorf("link %q: sent=%d err=%v, want %d", c.link, sent, err, c.want)
		}
	}
}

// The link goes out and comes back with a backup. One from before it has lines nobody tied.
func TestBackupCarriesTheTitleOfALine(t *testing.T) {
	const old = `{"broker_transactions_invest": [{"id": "line00000000001", "date": "2026-10-05 12:00:00.000Z", "description": "CREDITO", "amount": 10900, "balance": 10900}]}`
	app := newTestApp(t)
	check := func(when, want string) {
		t.Helper()
		records, err := app.FindAllRecords("broker_transactions_invest")
		if err != nil || len(records) != 1 {
			t.Fatalf("%s: %d lines, %v", when, len(records), err)
		}
		if got := records[0].GetString("link"); got != want {
			t.Errorf("%s: link = %q, want %q", when, got, want)
		}
	}
	mustImport(t, app, "overwrite", old)
	check("an old one", "")

	line, err := app.FindRecordById("broker_transactions_invest", "line00000000001")
	if err != nil {
		t.Fatal(err)
	}
	line.Set("link", "title0000000001") // no title has this id: nothing minds
	if err := app.Save(line); err != nil {
		t.Fatal(err)
	}
	backup, err := json.Marshal(map[string]any{"broker_transactions_invest": []*core.Record{line}})
	if err != nil {
		t.Fatal(err)
	}
	csv, err := collectionToCSV(app, "broker_transactions_invest")
	if err != nil || !strings.Contains(string(csv), "title0000000001") {
		t.Errorf("csv = %s, %v", csv, err)
	}
	mustImport(t, app, "append", old)
	check("append an old one", "title0000000001")
	mustImport(t, app, "overwrite", old)
	check("overwrite with an old one", "")
	mustImport(t, app, "overwrite", string(backup))
	check("overwrite with a new one", "title0000000001")
}

// So does a credit that fell in another account. A title from before it has it off.
func TestBackupCarriesACreditElsewhere(t *testing.T) {
	const old = `{"investments_invest": [{"id": "title0000000001", "name": "CDB", "kind": "cdb", "amount": 100}]}`
	app := newTestApp(t)
	title := func() *core.Record {
		t.Helper()
		r, err := app.FindRecordById("investments_invest", "title0000000001")
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	mustImport(t, app, "overwrite", old)
	stored := title()
	if stored.GetBool("credit_elsewhere") {
		t.Error("an old backup came with it on")
	}
	stored.Set("credit_elsewhere", true)
	if err := app.Save(stored); err != nil {
		t.Fatal(err)
	}
	backup, err := json.Marshal(map[string]any{"investments_invest": []*core.Record{stored}})
	if err != nil {
		t.Fatal(err)
	}
	mustImport(t, app, "overwrite", old)
	mustImport(t, app, "overwrite", string(backup))
	if !title().GetBool("credit_elsewhere") {
		t.Error("the backup lost it")
	}
}

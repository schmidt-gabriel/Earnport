package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"

	"earnport/backend/internal/bcb"
	"earnport/backend/internal/pending"
)

// What the reference rates, the notice of the bills and the redemptions read from the
// statement only show when they are together.

// everyInvestSetting has a value of its own in each field of settings_invest a form saves.
var everyInvestSetting = map[string]any{
	"cdi_rate": 14.9, "ipca_rate": 4.5, "ipca_rate_set": true, "selic_rate": 15.0, "selic_rate_set": true, "rates_mode": "manual",
	"cdi_typed_at": "2026-03-12 12:00:00.000Z", "ipca_typed_at": "2026-03-13 12:00:00.000Z", "selic_typed_at": "2026-03-14 12:00:00.000Z",
	"card_closing_day": 3, "card_due_day": 10, "notification_webhook_url": "https://example.com/hook",
	"pending_notice": "off", "pending_notice_side": "pj", "bills_notice": "off", "app_url": "https://app.example.com",
}

var centralSettings = map[string]any{
	"bcb_cdi": 13.65, "bcb_cdi_date": "2026-10-14 12:00:00.000Z", "bcb_cdi_at": "2026-10-15 12:00:00.000Z",
	"bcb_ipca": 4.82, "bcb_ipca_date": "2026-09-01 12:00:00.000Z", "bcb_ipca_at": "2026-10-15 12:00:00.000Z",
	"bcb_selic": 13.75, "bcb_selic_date": "2026-10-15 12:00:00.000Z", "bcb_selic_at": "2026-10-15 12:00:00.000Z",
	"bcb_waiting_since": "2026-10-13 12:00:00.000Z",
}

// changed are the collections with a field that came after 1274016.
var changed = []string{"settings_invest", "investments_invest", "broker_transactions_invest"}

// newFields are those that came after the version of main at 1274016.
func newFields(name string) bool {
	return strings.HasPrefix(name, "bcb_") || strings.HasSuffix(name, "_typed_at") ||
		slices.Contains([]string{"rates_mode", "bills_notice", "link", "credit_elsewhere"}, name)
}

func TestBackupCarriesTheNewFields(t *testing.T) {
	app := newTestApp(t)
	if err := EnsureSettings(app); err != nil {
		t.Fatal(err)
	}
	set(t, app, everyInvestSetting)
	set(t, app, centralSettings)
	title := addInvestment(t, app, "CDB Exemplo", 1000, "2026-10-12 12:00:00.000Z")
	title.Set("credit_elsewhere", true)
	if err := app.Save(title); err != nil {
		t.Fatal(err)
	}
	brokerLine(t, app, "2026-10-13", 1100.55, 1200.55, title.Id)

	// As /api/export/backup writes it, with every field.
	dump := func(app core.App) map[string][]map[string]any {
		t.Helper()
		all := map[string]any{}
		for _, c := range exportable {
			records, err := app.FindAllRecords(c.Name)
			if err != nil {
				t.Fatal(err)
			}
			all[c.Name] = records
		}
		raw, err := json.Marshal(all)
		if err != nil {
			t.Fatal(err)
		}
		var out map[string][]map[string]any
		if err := json.Unmarshal(raw, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	text := func(v any) string {
		raw, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	before := dump(app)
	seen := 0
	for _, c := range changed {
		for name, value := range before[c][0] {
			if newFields(name) {
				seen++
				if value == "" || value == 0.0 || value == false {
					t.Errorf("%s.%s has no value to follow", c, name)
				}
			}
		}
	}
	if seen != 17 { // rates 14, bills 1, broker line 1, title 1
		t.Errorf("%d new fields, want 17", seen)
	}

	other := newTestApp(t)
	mustImport(t, other, "overwrite", text(before))
	after := dump(other)
	for _, c := range changed {
		if len(after[c]) != 1 {
			t.Fatalf("%s: %d records", c, len(after[c]))
		}
		for name, want := range before[c][0] {
			if got := after[c][0][name]; got != want {
				t.Errorf("%s.%s = %v, want %v", c, name, got, want)
			}
		}
	}

	// The same file as 1274016 wrote it: everything it had, and nothing invented.
	old := dump(app)
	for _, c := range changed {
		for name := range old[c][0] {
			if newFields(name) {
				delete(old[c][0], name)
			}
		}
	}
	for _, target := range []core.App{newTestApp(t), other} { // empty, and over the new one
		mustImport(t, target, "overwrite", text(old))
		got := dump(target)
		for _, c := range changed {
			for name, value := range got[c][0] {
				if want, had := old[c][0][name]; had && value != want {
					t.Errorf("old %s.%s = %v, want %v", c, name, value, want)
				} else if !had && value != "" && value != 0.0 && value != false {
					t.Errorf("old %s.%s = %v, want empty", c, name, value)
				}
			}
		}
	}
}

// patcher saves fields of a record through the records API, as the app does.
func patcher(t *testing.T, app core.App) func(collection, id string, fields map[string]any) {
	t.Helper()
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	EnsureMasterUser(app, testEmail, testPassword)
	token, err := superuser(t, app, testEmail).NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	return func(collection, id string, fields map[string]any) {
		t.Helper()
		body, _ := json.Marshal(fields)
		req := httptest.NewRequest("PATCH", "/api/collections/"+collection+"/records/"+id, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		res := httptest.NewRecorder()
		mux.ServeHTTP(res, req)
		if res.Code != http.StatusOK {
			t.Fatalf("%s %v: %d %s", collection, fields, res.Code, res.Body)
		}
	}
}

// Telling the asset of a line changes that and nothing else, there or in the settings,
// and saving the settings leaves the answer.
func TestLinkAndSettingsKeepEachOther(t *testing.T) {
	app := newTestApp(t)
	if err := EnsureSettings(app); err != nil {
		t.Fatal(err)
	}
	keepOtherSettings(app)
	set(t, app, everyInvestSetting)
	set(t, app, centralSettings)
	title := addInvestment(t, app, "CDB Exemplo", 1000, "2026-10-12 12:00:00.000Z")
	line := brokerLine(t, app, "2026-10-13", 1100.55, 1200.55, "")
	line.Set("position", 3)
	save(t, app, line)
	read := func() map[string]map[string]any {
		t.Helper()
		all := map[string]map[string]any{}
		for _, c := range changed {
			records, err := app.FindAllRecords(c)
			if err != nil || len(records) != 1 {
				t.Fatalf("%s: %d records, %v", c, len(records), err)
			}
			raw, err := json.Marshal(records[0])
			if err != nil {
				t.Fatal(err)
			}
			var fields map[string]any
			if err := json.Unmarshal(raw, &fields); err != nil {
				t.Fatal(err)
			}
			delete(fields, "updated")
			all[c] = fields
		}
		return all
	}
	settings, err := notificationSettings(app)
	if err != nil {
		t.Fatal(err)
	}
	want := read()
	patch := patcher(t, app)
	for _, save := range []struct {
		collection, id, field string
		value                 any
	}{
		{"broker_transactions_invest", line.Id, "link", title.Id},
		{"settings_invest", settings.Id, "bills_notice", "on"},
		{"settings_invest", settings.Id, "cdi_rate", 12.5},
		{"broker_transactions_invest", line.Id, "link", "none"},
		{"broker_transactions_invest", line.Id, "link", ""},
	} {
		patch(save.collection, save.id, map[string]any{save.field: save.value})
		want[save.collection][save.field] = save.value
		if got := read(); !reflect.DeepEqual(got, want) {
			t.Errorf("%s = %v: got %v, want %v", save.field, save.value, got, want)
		}
	}
}

// Each form sends the fields it owns, and Banco Central writes only its own, even over
// settings that were read before it.
func TestSettingsFormsKeepEachOther(t *testing.T) {
	app := newTestApp(t)
	if err := EnsureSettings(app); err != nil {
		t.Fatal(err)
	}
	set(t, app, everyInvestSetting)
	set(t, app, map[string]any{"rates_mode": "auto"})
	fake := &central{}
	fake.set(map[string]string{"4389": answerOf("14/10/2026", 13.65), "13522": answerOf("01/09/2026", 4.82), "432": answerOf("15/10/2026", 13.75)})
	srv := httptest.NewServer(fake)
	defer srv.Close()
	client := bcb.NewClient()
	client.BaseURL = srv.URL
	u := &ratesUpdater{app: app, client: client, ctx: t.Context()}

	want := map[string]any{}
	for name, value := range everyInvestSetting {
		want[name] = value
	}
	for name, value := range centralSettings {
		if name != "bcb_waiting_since" {
			want[name] = value
		}
	}
	want["rates_mode"] = "auto"
	check := func(when string) {
		t.Helper()
		r, err := notificationSettings(app)
		if err != nil {
			t.Fatal(err)
		}
		expected := core.NewRecord(r.Collection())
		for name, value := range want {
			expected.Set(name, value)
			if r.GetString(name) != expected.GetString(name) {
				t.Errorf("%s: %s = %q, want %q", when, name, r.GetString(name), expected.GetString(name))
			}
		}
	}
	// The rates come in just after the form's record is read and before it is written.
	meanwhile := func() {}
	keepOtherSettings(app)
	app.OnRecordUpdateRequest("settings_invest").BindFunc(func(e *core.RecordRequestEvent) error {
		meanwhile()
		return e.Next()
	})
	patch := patcher(t, app)
	settings, err := notificationSettings(app)
	if err != nil {
		t.Fatal(err)
	}
	form := func(when string, fields map[string]any) {
		t.Helper()
		patch("settings_invest", settings.Id, fields)
		for name, value := range fields {
			want[name] = value
		}
		check(when)
	}
	meanwhile = func() {
		if got, err := u.update(at("2026-10-15", 6)); err != nil || len(got.Updated) != 3 {
			t.Errorf("got %+v, %v", got, err)
		}
	}
	form("Notificações, with the rates arriving", map[string]any{
		"notification_webhook_url": "https://example.com/other", "pending_notice": "on", "pending_notice_side": "both",
		"bills_notice": "on", "app_url": "https://other.example.com",
	})
	meanwhile = func() {}
	form("Taxas", map[string]any{"rates_mode": "manual", "cdi_rate": 12.5, "cdi_typed_at": "2026-10-16 12:00:00.000Z"})
	form("the days of the card", map[string]any{"card_closing_day": 7, "card_due_day": 14})
}

// A webhook and a Banco Central that never answer hold neither each other nor what the
// routine has to register, and each step gives up by itself.
func TestRoutineWithEverythingHanging(t *testing.T) {
	app, _, bills := billsApp(t)
	release := make(chan struct{})
	hang := http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-release })
	hook, bank := httptest.NewServer(hang), httptest.NewServer(hang)
	defer bank.Close()
	defer hook.Close()
	defer close(release)
	setWebhook(t, app, hook.URL)
	impatient := &http.Client{Timeout: 200 * time.Millisecond}
	client := bcb.NewClient()
	client.BaseURL = bank.URL // with its own 10 seconds: it is still hanging at the end
	ctx := t.Context()
	u := &ratesUpdater{app: app, client: client, ctx: ctx}

	weekly := newNotifier(t, app)
	weekly.run(t, at("2026-10-14", 10))
	weekly.client, bills.client = impatient, impatient
	add(t, app, "recurring_services", map[string]any{"name": "Internet", "exp_day": 5, "default_amount": 50, "payment_type": "auto"})
	addBill(t, app, "Automática", "2026-10-19", map[string]any{"payment_type": "auto"})
	addBill(t, app, "Curso", "2026-10-19", nil)
	addBill(t, app, "Atrasada", "2026-10-01", nil)
	addInvestment(t, app, "CDB Exemplo", 100, "2026-10-20 12:00:00.000Z")

	rates := make(chan struct{})
	go func() { defer close(rates); _, _ = u.update(at("2026-10-19", 6)) }()
	began := time.Now()
	got := runRoutine(app, impatient, weekly, bills, at("2026-10-19", 6))
	if took := time.Since(began); took > 5*time.Second {
		t.Errorf("took %v", took)
	}
	if got.Created != 1 || got.Paid != 1 || !got.Bills || !got.Checking || !slices.Equal(got.Failed, []string{"maturity"}) {
		t.Errorf("got %+v", got)
	}
	weekly.running.Lock() // both are over, though nothing was delivered
	weekly.running.Unlock()
	bills.running.Lock()
	bills.running.Unlock()
	select {
	case <-rates:
		t.Error("the rates were not hanging")
	default:
	}
	if n, _ := app.CountRecords("notifications_invest"); n != 1 { // the week of the install
		t.Errorf("%d recorded", n)
	}

	// The webhook back and Banco Central still out: all the notices go out.
	in := newInbox(t)
	setWebhook(t, app, in.URL)
	got = runRoutine(app, impatient, weekly, bills, at("2026-10-19", 7))
	weekly.running.Lock()
	defer weekly.running.Unlock()
	bills.running.Lock()
	defer bills.running.Unlock()
	if got.Notified != 1 || len(got.Failed) != 0 {
		t.Errorf("back: %+v", got)
	}
	in.expect(t, "back", 3)
}

// The routine asks the statement which titles are still held, and sends the maturities, the
// bills and the count of the week. Any of the three that fails leaves the others.
func TestRoutineWithTheStatement(t *testing.T) {
	const maturity = "Mantido (XP) vence em 3 dias (22/10/2026)."
	const bill = "Earnport: 1 conta vence hoje."
	const week = "Earnport: 3 pendências.\nCNPJ · Despesas: 1\nCPF · Conta investimento: 1\nCPF · Renda Fixa: 1"
	for _, c := range []struct {
		name   string
		spoil  func(t *testing.T, app core.App, weekly *pendingNotifier, bills *billsNotifier)
		failed []string
		want   []string
	}{
		{"all well", nil, nil, []string{maturity, bill, week}},
		{"maturity", func(t *testing.T, app core.App, _ *pendingNotifier, _ *billsNotifier) {
			set(t, app, map[string]any{"pending_notice_side": "pj"})
			for _, name := range []string{"fii_dividends_invest", "fiis_invest"} { // no question of the CPF has an answer
				col, err := app.FindCollectionByNameOrId(name)
				if err != nil {
					t.Fatal(err)
				}
				if err := app.Delete(col); err != nil {
					t.Fatal(err)
				}
			}
		}, []string{"maturity"}, []string{bill, "Earnport: 1 pendência.\nCNPJ · Despesas: 1"}},
		{"bills", func(_ *testing.T, _ core.App, _ *pendingNotifier, bills *billsNotifier) {
			bills.timeout = time.Nanosecond
		}, nil, []string{maturity, week}},
		{"week", func(_ *testing.T, _ core.App, weekly *pendingNotifier, _ *billsNotifier) {
			weekly.timeout = time.Nanosecond
		}, nil, []string{maturity, bill, "Não foi possível conferir as pendências."}},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, in, bills := billsApp(t)
			weekly := newNotifier(t, app)
			weekly.run(t, at("2026-10-14", 10))
			set(t, app, map[string]any{"bcb_waiting_since": "2026-10-01 12:00:00.000Z"})
			addBill(t, app, "Curso", "2026-10-19", nil)
			addBill(t, app, "Atrasada", "2026-10-01", nil)
			title := func(name, maturity string) string {
				inv := addInvestment(t, app, name, 100, maturity+" 12:00:00.000Z")
				inv.Set("applied_at", "2026-01-02 12:00:00.000Z")
				inv.Set("indexer", "cdi")
				inv.Set("rate_pct", 100)
				save(t, app, inv)
				return inv.Id
			}
			title("Mantido", "2026-10-22")
			title("Vencido", "2026-10-16")
			redeemed := title("Resgatado", "2026-10-20")
			brokerLine(t, app, "2026-10-05", 104, 104, redeemed)
			brokerLine(t, app, "2026-10-06", 7, 111, "") // asked

			// Titles are estimated with a rate that is old until Banco Central answers.
			titles := func(when string, want int) {
				t.Helper()
				side, err := pending.Check(t.Context(), app, "pf", "2026-10-19")
				if err != nil {
					t.Fatal(err)
				}
				if last := side.Pages[len(side.Pages)-1]; last != (pending.Page{Page: "Renda Fixa", Count: want}) {
					t.Errorf("%s: %+v, want %d", when, last, want)
				}
			}
			titles("before the rates", 2)
			fake := &central{}
			fake.set(map[string]string{"4389": answerOf("16/10/2026", 13.65), "13522": answerOf("01/09/2026", 4.82), "432": answerOf("19/10/2026", 13.75)})
			bank := httptest.NewServer(fake)
			defer bank.Close()
			client := bcb.NewClient()
			client.BaseURL = bank.URL
			u := &ratesUpdater{app: app, client: client, ctx: t.Context()}
			if got, err := u.update(at("2026-10-19", 6)); err != nil || len(got.Updated) != 3 {
				t.Fatalf("got %+v, %v", got, err)
			}
			titles("after them", 1)

			if c.spoil != nil {
				c.spoil(t, app, weekly, bills)
			}
			got := runRoutine(app, http.DefaultClient, weekly, bills, at("2026-10-19", 6))
			weekly.running.Lock()
			defer weekly.running.Unlock()
			bills.running.Lock()
			defer bills.running.Unlock()
			if !slices.Equal(got.Failed, c.failed) || !got.Bills || !got.Checking {
				t.Errorf("got %+v", got)
			}
			texts := in.texts(t)
			slices.Sort(texts)
			slices.Sort(c.want)
			if !slices.Equal(texts, c.want) {
				t.Errorf("texts = %q, want %q", texts, c.want)
			}
		})
	}
}

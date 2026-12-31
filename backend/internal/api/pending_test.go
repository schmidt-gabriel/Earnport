package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"earnport/backend/internal/pending"
)

// inbox is a webhook that keeps every body it was sent, delivered or not.
type inbox struct {
	*httptest.Server
	mu     sync.Mutex
	bodies []string
	status int
}

func newInbox(t *testing.T) *inbox {
	in := &inbox{status: http.StatusOK}
	in.Server = httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		in.mu.Lock()
		defer in.mu.Unlock()
		in.bodies = append(in.bodies, string(body))
		rw.WriteHeader(in.status)
	}))
	t.Cleanup(in.Close)
	return in
}

func (in *inbox) answer(status int) {
	in.mu.Lock()
	defer in.mu.Unlock()
	in.status = status
}

func newNotifier(t *testing.T, app core.App) *pendingNotifier {
	return &pendingNotifier{app: app, client: http.DefaultClient, timeout: time.Minute, ctx: t.Context()}
}

// run starts the check of the week and waits for it, if there is one.
func (n *pendingNotifier) run(t *testing.T, now time.Time) bool {
	t.Helper()
	began, err := n.start(now)
	if err != nil {
		t.Fatal(err)
	}
	n.running.Lock()
	defer n.running.Unlock()
	return began
}

// expect checks how many notices arrived so far.
func (in *inbox) expect(t *testing.T, when string, want int) {
	t.Helper()
	in.mu.Lock()
	defer in.mu.Unlock()
	if len(in.bodies) != want {
		t.Fatalf("%s: %d notices, want %d: %v", when, len(in.bodies), want, in.bodies)
	}
}

func set(t *testing.T, app core.App, fields map[string]any) {
	t.Helper()
	settings, err := notificationSettings(app)
	if err != nil || settings == nil {
		t.Fatal("no settings", err)
	}
	for name, value := range fields {
		settings.Set(name, value)
	}
	if err := app.Save(settings); err != nil {
		t.Fatal(err)
	}
}

func add(t *testing.T, app core.App, collection string, fields map[string]any) {
	t.Helper()
	col, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		t.Fatal(err)
	}
	r := core.NewRecord(col)
	for name, value := range fields {
		r.Set(name, value)
	}
	if err := app.Save(r); err != nil {
		t.Fatal(err)
	}
}

// addPending leaves two items on Despesas and one on Renda Fixa.
func addPending(t *testing.T, app core.App) {
	t.Helper()
	for _, payee := range []string{"Fulano Secreto", "Beltrano Secreto"} {
		add(t, app, "expenses", map[string]any{
			"date": "2026-09-10 12:00:00.000Z", "payee": payee, "category": "Outros", "amount": 43.21, "scheduled": true,
		})
	}
	addInvestment(t, app, "CDB Secreto", 98.76, "2026-09-01 12:00:00.000Z")
	inv, err := app.FindFirstRecordByData("investments_invest", "name", "CDB Secreto")
	if err != nil {
		t.Fatal(err)
	}
	inv.Set("applied_at", "2026-01-02 12:00:00.000Z")
	inv.Set("indexer", "cdi")
	inv.Set("rate_pct", 100)
	if err := app.Save(inv); err != nil {
		t.Fatal(err)
	}
}

func at(day string, hour int) time.Time {
	d, err := time.ParseInLocation("2006-01-02", day, time.Local)
	if err != nil {
		panic(err)
	}
	return d.Add(time.Duration(hour)*time.Hour + 3*time.Second)
}

func TestPendingNoticeOfTheWeek(t *testing.T) {
	app := newTestApp(t)
	in := newInbox(t)
	setWebhook(t, app, in.URL)
	set(t, app, map[string]any{"app_url": "https://app.example.com"})
	addPending(t, app)
	n := newNotifier(t, app)

	n.run(t, at("2026-10-14", 10)) // a Wednesday
	in.expect(t, "installed mid-week", 0)
	n.run(t, at("2026-10-18", 6))
	in.expect(t, "Sunday", 0)
	n.run(t, at("2026-10-19", 5))
	in.expect(t, "Monday before 06:00", 0)

	n.run(t, at("2026-10-19", 6))
	in.expect(t, "Monday", 1)
	want := map[string]any{
		"event": "pending.weekly",
		"text":  "Earnport: 3 pendências.\nCNPJ · Despesas: 2\nCPF · Renda Fixa: 1\nhttps://app.example.com/pj/pendencias",
		"total": 3.0,
		"url":   "https://app.example.com/pj/pendencias",
		"pages": []any{
			map[string]any{"side": "CNPJ", "page": "Despesas", "count": 2.0},
			map[string]any{"side": "CPF", "page": "Renda Fixa", "count": 1.0},
		},
	}
	var got map[string]any
	if err := json.Unmarshal([]byte(in.bodies[0]), &got); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("notice = %v, want %v", got, want)
	}

	if n.run(t, at("2026-10-19", 9)) {
		t.Error("the week was checked again")
	}
	newNotifier(t, app).run(t, at("2026-10-21", 9)) // restarted
	in.expect(t, "the same week", 1)

	n.run(t, at("2026-10-28", 15))
	in.expect(t, "off on Monday, on again on Wednesday", 2)
	n.run(t, at("2026-11-02", 6))
	in.expect(t, "the Monday after", 3)

	logged, err := app.FindRecordsByFilter("notifications_invest", "key ~ 'pending:%'", "", 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(logged) != 1 || logged[0].GetString("key") != "pending:2026-W45" {
		t.Errorf("weeks kept: %v", logged)
	}
}

// Installed in the small hours of a Monday, that same day is the first one.
func TestPendingNoticeInstalledBeforeMondayMorning(t *testing.T) {
	app := newTestApp(t)
	in := newInbox(t)
	setWebhook(t, app, in.URL)
	addPending(t, app)
	n := newNotifier(t, app)
	n.run(t, at("2026-10-19", 2))
	in.expect(t, "at once", 0)
	n.run(t, at("2026-10-19", 6))
	in.expect(t, "at 06:00", 1)
	if strings.Contains(in.bodies[0], "http") {
		t.Errorf("a link without an address: %s", in.bodies[0])
	}
}

func TestPendingNoticeSides(t *testing.T) {
	for only, want := range map[string]string{
		"pj": "Earnport: 2 pendências.\nCNPJ · Despesas: 2\nhttp://app/pj/pendencias",
		"pf": "Earnport: 1 pendência.\nCPF · Renda Fixa: 1\nhttp://app/pf/pendencias",
		"":   "Earnport: 3 pendências.\nCNPJ · Despesas: 2\nCPF · Renda Fixa: 1\nhttp://app/pj/pendencias",
	} {
		app := newTestApp(t)
		in := newInbox(t)
		setWebhook(t, app, in.URL)
		set(t, app, map[string]any{"app_url": "http://app", "pending_notice_side": only, "pending_notice": ""})
		addPending(t, app)
		n := newNotifier(t, app)
		n.run(t, at("2026-10-14", 10))
		n.run(t, at("2026-10-19", 6))
		in.expect(t, "side "+only, 1)
		var notice pendingNotice
		if err := json.Unmarshal([]byte(in.bodies[0]), &notice); err != nil {
			t.Fatal(err)
		}
		if notice.Text != want {
			t.Errorf("side %q: %q, want %q", only, notice.Text, want)
		}
	}
}

// Off, without a webhook or with nothing pending: silence, and the week is over.
func TestPendingNoticeNotSent(t *testing.T) {
	for name, prepare := range map[string]func(app core.App, in *inbox){
		"off": func(app core.App, in *inbox) {
			addPending(t, app)
			set(t, app, map[string]any{"pending_notice": "off"})
		},
		"no webhook": func(app core.App, in *inbox) {
			addPending(t, app)
			setWebhook(t, app, "")
		},
		"nothing pending": func(app core.App, in *inbox) {},
	} {
		t.Run(name, func(t *testing.T) {
			app := newTestApp(t)
			in := newInbox(t)
			setWebhook(t, app, in.URL)
			prepare(app, in)
			n := newNotifier(t, app)
			n.run(t, at("2026-10-14", 10))
			n.run(t, at("2026-10-19", 6))
			in.expect(t, "Monday", 0)

			// What comes up, or is turned on, later in the week waits for Monday.
			setWebhook(t, app, in.URL)
			set(t, app, map[string]any{"pending_notice": "on"})
			if name == "nothing pending" {
				addPending(t, app)
			}
			if n.run(t, at("2026-10-22", 6)) {
				t.Error("the week was still open")
			}
			n.run(t, at("2026-10-26", 6))
			in.expect(t, "the Monday after", 1)
		})
	}
}

func TestPendingNoticeRetriesAFailedDelivery(t *testing.T) {
	app := newTestApp(t)
	in := newInbox(t)
	setWebhook(t, app, in.URL)
	addPending(t, app)
	n := newNotifier(t, app)
	n.run(t, at("2026-10-14", 10))
	in.answer(http.StatusBadGateway)
	n.run(t, at("2026-10-19", 6))
	n.run(t, at("2026-10-20", 6))
	in.expect(t, "failing", 2)
	in.answer(http.StatusOK)
	n.run(t, at("2026-10-21", 6))
	n.run(t, at("2026-10-22", 6))
	in.expect(t, "recovered", 3)
}

// A check that takes too long is told once in the week, and tried again on the next.
func TestPendingNoticeWhenTheCheckFails(t *testing.T) {
	app := newTestApp(t)
	in := newInbox(t)
	setWebhook(t, app, in.URL)
	addPending(t, app)
	n := newNotifier(t, app)
	n.run(t, at("2026-10-14", 10))
	n.timeout = time.Nanosecond
	n.run(t, at("2026-10-19", 6))
	n.timeout = time.Minute
	n.run(t, at("2026-10-20", 6))
	in.expect(t, "the week", 1)
	if want := `{"event":"pending.failed","text":"Não foi possível conferir as pendências."}`; in.bodies[0] != want {
		t.Errorf("notice = %s", in.bodies[0])
	}
	n.run(t, at("2026-10-26", 6))
	in.expect(t, "the week after", 2)
	if !strings.Contains(in.bodies[1], pendingEvent) {
		t.Errorf("notice = %s", in.bodies[1])
	}
}

// Startup, cron and "Rodar agora" at the same moment send it once.
func TestPendingNoticeRunsOneAtATime(t *testing.T) {
	app := newTestApp(t)
	in := newInbox(t)
	setWebhook(t, app, in.URL)
	addPending(t, app)
	n := newNotifier(t, app)
	n.run(t, at("2026-10-14", 10))
	var all sync.WaitGroup
	for range 8 {
		all.Go(func() { _, _ = n.start(at("2026-10-19", 6)) })
	}
	all.Wait()
	n.run(t, at("2026-10-19", 6))
	in.expect(t, "all at once", 1)
}

// The data the rules were checked with in node, stored here and read back, counts the
// same: the lists, their order and their JSON are what the app gets.
func TestPendingCheckReadsAsTheApp(t *testing.T) {
	raw, err := os.ReadFile("../pending/testdata/pending.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Data  map[string]map[string]json.RawMessage
		Cases []struct {
			Zone, Today, Side string
			Count             pending.Side
		}
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	pj, pf := fixture.Data["pj"], fixture.Data["pf"]
	backup, err := json.Marshal(map[string]json.RawMessage{
		"account_transactions": pj["transactions"], "account_rules": pj["rules"], "imports": pj["imports"],
		"expenses": pj["expenses"], "profit_distributions": pj["profits"], "platforms": pj["platforms"],
		"recurring_services": pj["services"], "tax_periods": pj["taxes"], "account_transactions_invest": pf["transactions"],
		"account_rules_invest": pf["rules"], "card_invoices_invest": pf["invoices"],
		"card_transactions_invest": pf["purchases"], "card_rules_invest": pf["cardRules"],
		"settings_invest": pf["settings"], "broker_transactions_invest": pf["broker"],
		"investments_invest": pf["investments"], "fiis_invest": pf["fiis"], "fii_dividends_invest": pf["dividends"],
	})
	if err != nil {
		t.Fatal(err)
	}
	app := newTestApp(t)
	importAll(t, app, "overwrite", string(backup))
	local := time.Local
	defer func() { time.Local = local }()
	for _, c := range fixture.Cases {
		if time.Local, err = time.LoadLocation(c.Zone); err != nil {
			t.Fatal(err)
		}
		got, err := pending.Check(t.Context(), app, c.Side, c.Today)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, c.Count) {
			t.Errorf("%s %s %s: %+v, want %+v", c.Zone, c.Today, c.Side, got, c.Count)
		}
	}
	// The sample of "Testar" is of pages that exist.
	for i, side := range []string{"pj", "pf"} {
		got, err := pending.Check(t.Context(), app, side, "2026-10-15")
		if err != nil {
			t.Fatal(err)
		}
		if s := samplePending[i]; s.Name != got.Name || s.Route != got.Route {
			t.Errorf("sample of %s: %s %s, want %s %s", side, s.Name, s.Route, got.Name, got.Route)
		}
	}
}

func importAll(t *testing.T, app core.App, mode, backup string) {
	t.Helper()
	re := &core.RequestEvent{App: app}
	re.Request = httptest.NewRequest("POST", "/api/import/backup?mode="+mode, strings.NewReader(completeBackup(backup)))
	re.Response = httptest.NewRecorder()
	if err := importBackup(app, re); err != nil {
		t.Fatal(err)
	}
}

// A backup from before the notice had settings turns it on, and one that has them
// restores the choice. Appending keeps what is there.
func TestImportKeepsThePendingNotice(t *testing.T) {
	const old = `{"settings_invest": [{"id": "settings0000001", "notification_webhook_url": "https://example.com/hook"}]}`
	const off = `{"settings_invest": [{"id": "settings0000001", "notification_webhook_url": "https://example.com/hook",
		"pending_notice": "off", "pending_notice_side": "pf", "app_url": "https://app.example.com"}]}`
	app := newTestApp(t)
	n := newNotifier(t, app)
	n.run(t, at("2026-10-14", 10))
	importAll(t, app, "overwrite", off)
	importAll(t, app, "append", old)
	if s, err := n.due(at("2026-10-19", 6)); err != nil || s != nil {
		t.Errorf("off in the backup, yet due (%v)", err)
	}
	s, err := notificationSettings(app)
	if err != nil || s.GetString("pending_notice_side") != "pf" || s.GetString("app_url") != "https://app.example.com" {
		t.Errorf("settings not restored: %v %v", s, err)
	}
	importAll(t, app, "overwrite", old)
	if s, err := n.due(at("2026-10-26", 6)); err != nil || s == nil {
		t.Errorf("an older backup turned the notice off (%v)", err)
	}
}

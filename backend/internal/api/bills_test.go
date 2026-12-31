package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"earnport/backend/internal/pending"
)

func newBillsNotifier(t *testing.T, app core.App) *billsNotifier {
	return &billsNotifier{app: app, client: http.DefaultClient, timeout: time.Minute, ctx: t.Context()}
}

// run starts the check of the day and waits for it, if there is one.
func (n *billsNotifier) run(t *testing.T, now time.Time) bool {
	t.Helper()
	began, err := n.start(now)
	if err != nil {
		t.Fatal(err)
	}
	n.running.Lock()
	defer n.running.Unlock()
	return began
}

// texts are the messages that arrived so far.
func (in *inbox) texts(t *testing.T) []string {
	t.Helper()
	in.mu.Lock()
	defer in.mu.Unlock()
	texts := []string{}
	for _, body := range in.bodies {
		var got struct{ Text string }
		if err := json.Unmarshal([]byte(body), &got); err != nil {
			t.Fatal(err)
		}
		texts = append(texts, got.Text)
	}
	return texts
}

func (in *inbox) expectTexts(t *testing.T, when string, want ...string) {
	t.Helper()
	if got := in.texts(t); !slices.Equal(got, want) {
		t.Fatalf("%s: %q, want %q", when, got, want)
	}
}

func addBill(t *testing.T, app core.App, payee, day string, more map[string]any) {
	t.Helper()
	fields := map[string]any{"date": day + " 12:00:00.000Z", "payee": payee, "category": "Outros", "amount": 43.21, "scheduled": true}
	for name, value := range more {
		fields[name] = value
	}
	add(t, app, "expenses", fields)
}

// addService adds a service that already had an expense in the month `since`: without one it
// is only due from the day it is added, which here is the day the test runs.
func addService(t *testing.T, app core.App, name string, day int, kind, since string) {
	t.Helper()
	add(t, app, "recurring_services", map[string]any{"name": name, "exp_day": day, "default_amount": 98.76, "payment_type": kind})
	addBill(t, app, name, since+"-01", map[string]any{"scheduled": false})
}

// billsApp has a webhook set and its settings as a fresh install leaves them.
func billsApp(t *testing.T) (core.App, *inbox, *billsNotifier) {
	t.Helper()
	app := newTestApp(t)
	if err := EnsureSettings(app); err != nil {
		t.Fatal(err)
	}
	in := newInbox(t)
	setWebhook(t, app, in.URL)
	return app, in, newBillsNotifier(t, app)
}

func TestBillsNoticeText(t *testing.T) {
	bills := func(today, later int) (all []pending.Bill) {
		for range today {
			all = append(all, pending.Bill{Days: 0})
		}
		for range later {
			all = append(all, pending.Bill{Days: 3})
		}
		return all
	}
	for _, c := range []struct {
		today, later int
		want         string
	}{
		{1, 0, "Earnport: 1 conta vence hoje."},
		{2, 0, "Earnport: 2 contas vencem hoje."},
		{0, 1, "Earnport: 1 conta vence em 3 dias."},
		{0, 2, "Earnport: 2 contas vencem em 3 dias."},
		{1, 2, "Earnport: 1 conta vence hoje, 2 vencem em 3 dias."},
		{2, 1, "Earnport: 2 contas vencem hoje, 1 vence em 3 dias."},
	} {
		if got := newBillsNotice(bills(c.today, c.later), "").Text; got != c.want {
			t.Errorf("%d and %d: %q, want %q", c.today, c.later, got, c.want)
		}
	}
}

func TestBillsNotice(t *testing.T) {
	app, in, n := billsApp(t)
	set(t, app, map[string]any{"app_url": "https://app.example.com"})
	addBill(t, app, "Fulano Secreto", "2026-10-15", nil)
	addBill(t, app, "Beltrano Secreto", "2026-10-18", nil)
	addService(t, app, "Aluguel Secreto", 18, "manual", "2026-09")
	// None of these: automatic, paid and already late.
	addBill(t, app, "Automática", "2026-10-18", map[string]any{"payment_type": "auto"})
	addService(t, app, "Internet", 15, "auto", "2026-09")
	addBill(t, app, "Paga", "2026-10-15", map[string]any{"paid": true})
	addBill(t, app, "Atrasada", "2026-10-14", nil)

	if n.run(t, at("2026-10-15", 5)) {
		t.Error("checked before 06:00")
	}
	in.expect(t, "before 06:00", 0)
	n.run(t, at("2026-10-15", 6))
	in.expect(t, "at 06:00", 1)
	var got map[string]any
	if err := json.Unmarshal([]byte(in.bodies[0]), &got); err != nil {
		t.Fatal(err)
	}
	want := map[string]any{
		"event": "bills.due",
		"text":  "Earnport: 1 conta vence hoje, 2 vencem em 3 dias.\nhttps://app.example.com/pj/geral",
		"total": 3.0,
		"url":   "https://app.example.com/pj/geral",
		"moments": []any{
			map[string]any{"days": 0.0, "count": 1.0},
			map[string]any{"days": 3.0, "count": 2.0},
		},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("notice = %v, want %v", got, want)
	}

	n.run(t, at("2026-10-15", 9))
	newBillsNotifier(t, app).run(t, at("2026-10-15", 22)) // restarted
	n.run(t, at("2026-10-16", 6))
	n.run(t, at("2026-10-17", 6))
	in.expect(t, "told already", 1)
	n.run(t, at("2026-10-18", 6))
	in.expect(t, "the day of the others", 2)
	if got := in.texts(t)[1]; got != "Earnport: 2 contas vencem hoje.\nhttps://app.example.com/pj/geral" {
		t.Errorf("text = %q", got)
	}
}

// Off at 06:00, the notice of the day goes out at the next start; of a day the server was
// off to the end nothing is told later.
func TestBillsNoticeAfterTheServerWasOff(t *testing.T) {
	app, in, n := billsApp(t)
	addBill(t, app, "Curso", "2026-10-18", nil)
	addBill(t, app, "Outro curso", "2026-10-25", nil)
	n.run(t, at("2026-10-15", 19))
	in.expectTexts(t, "on in the evening", "Earnport: 1 conta vence em 3 dias.")
	n.run(t, at("2026-10-19", 6)) // off on the 18th
	n.run(t, at("2026-10-23", 6)) // off on the 22nd
	in.expect(t, "the day after", 1)
	n.run(t, at("2026-10-25", 6))
	in.expect(t, "the day of the second", 2)
}

func TestBillsNoticeRetriesAFailedDelivery(t *testing.T) {
	app, in, n := billsApp(t)
	addBill(t, app, "Curso", "2026-10-15", nil)
	in.answer(http.StatusBadGateway)
	n.run(t, at("2026-10-15", 6))
	if logged, _ := app.CountRecords("notifications_invest"); logged != 0 {
		t.Errorf("%d recorded as sent", logged)
	}
	in.answer(http.StatusOK)
	n.run(t, at("2026-10-15", 7))
	n.run(t, at("2026-10-15", 8))
	in.expectTexts(t, "failed and recovered", "Earnport: 1 conta vence hoje.", "Earnport: 1 conta vence hoje.")
}

// A bill moved to another day is announced again, across the end of the year, and one that
// comes up later in the day on its own.
func TestBillsNoticeWhenTheDueDateChanges(t *testing.T) {
	app, in, n := billsApp(t)
	const soon, now = "Earnport: 1 conta vence em 3 dias.", "Earnport: 1 conta vence hoje."
	addBill(t, app, "Curso", "2026-12-31", nil)
	n.run(t, at("2026-12-28", 6))
	in.expectTexts(t, "as entered", soon)
	bill, err := app.FindFirstRecordByData("expenses", "payee", "Curso")
	if err != nil {
		t.Fatal(err)
	}
	bill.Set("date", "2027-01-01 12:00:00.000Z")
	if err := app.Save(bill); err != nil {
		t.Fatal(err)
	}
	n.run(t, at("2026-12-29", 6))
	in.expectTexts(t, "moved a day", soon, soon)
	n.run(t, at("2026-12-31", 6))
	n.run(t, at("2027-01-01", 6))
	in.expectTexts(t, "on the new day only", soon, soon, now)
	addBill(t, app, "Outro", "2027-01-01", nil)
	n.run(t, at("2027-01-01", 9))
	in.expectTexts(t, "entered on the day", soon, soon, now, now)
}

func TestBillsNoticeOfAServiceEveryMonth(t *testing.T) {
	app, in, n := billsApp(t)
	addService(t, app, "Contador", 31, "manual", "2026-12")
	for _, day := range []string{"2027-01-28", "2027-01-31", "2027-02-25", "2027-02-28"} {
		n.run(t, at(day, 6))
	}
	in.expect(t, "two months", 4)
	n.run(t, at("2027-02-28", 7))
	in.expect(t, "again", 4)
}

// The DARFs of a quarter not stored yet come from the assessment, which the check does not lock.
func TestBillsNoticeOfTheQuarter(t *testing.T) {
	app, in, n := billsApp(t)
	add(t, app, "platforms", map[string]any{"name": "Exemplo", "active": true})
	platform, err := app.FindFirstRecordByData("platforms", "name", "Exemplo")
	if err != nil {
		t.Fatal(err)
	}
	add(t, app, "imports", map[string]any{
		"platform": platform.Id, "amount_usd": 20000, "convert_day": "2026-11-10 12:00:00.000Z", "rate": 5, "amount_brl": 100000,
	})
	n.run(t, at("2027-01-26", 6))
	in.expectTexts(t, "IRPJ and CSLL", "Earnport: 2 contas vencem em 3 dias.")
	// The CSLL, 9% of 32%, is paid a day early: only the IRPJ is left.
	add(t, app, "expenses", map[string]any{
		"date": "2027-01-28 12:00:00.000Z", "payee": "DARF CSLL", "category": "Imposto", "amount": 2880,
	})
	n.run(t, at("2027-01-29", 6))
	in.expectTexts(t, "one paid", "Earnport: 2 contas vencem em 3 dias.", "Earnport: 1 conta vence hoje.")
	if locked, _ := app.CountRecords("tax_periods"); locked != 0 {
		t.Error("the check locked the quarter")
	}
}

// Off, without a webhook or with nothing due: silence. Turned on, it works from that day.
func TestBillsNoticeNotSent(t *testing.T) {
	app, in, n := billsApp(t)
	n.run(t, at("2026-10-15", 6))
	addBill(t, app, "Curso", "2026-10-15", nil)
	set(t, app, map[string]any{"bills_notice": "off"})
	if n.run(t, at("2026-10-15", 6)) {
		t.Error("checked while off")
	}
	set(t, app, map[string]any{"bills_notice": "on"})
	setWebhook(t, app, "")
	if n.run(t, at("2026-10-15", 6)) {
		t.Error("checked without a webhook")
	}
	in.expect(t, "nothing to tell", 0)
	setWebhook(t, app, in.URL)
	n.run(t, at("2026-10-15", 6))
	in.expect(t, "on again", 1)
}

// Rules that do not answer in time leave the bills for the next run.
func TestBillsNoticeWhenTheCheckFails(t *testing.T) {
	app, in, n := billsApp(t)
	addBill(t, app, "Curso", "2026-10-15", nil)
	n.timeout = time.Nanosecond
	n.run(t, at("2026-10-15", 6))
	in.expect(t, "out of time", 0)
	n.timeout = time.Minute
	n.run(t, at("2026-10-15", 7))
	in.expect(t, "the next run", 1)
}

// Startup, cron and "Rodar agora" at the same moment send it once.
func TestBillsNoticeRunsOneAtATime(t *testing.T) {
	app, in, n := billsApp(t)
	addBill(t, app, "Curso", "2026-10-15", nil)
	var all sync.WaitGroup
	for range 8 {
		all.Go(func() { _, _ = n.start(at("2026-10-15", 6)) })
	}
	all.Wait()
	n.run(t, at("2026-10-15", 6))
	in.expect(t, "all at once", 1)
}

// The routine pays what is automatic first, and the weekly notice goes out as before.
func TestRoutineSendsBothNotices(t *testing.T) {
	app, in, bills := billsApp(t)
	addBill(t, app, "Automática", "2026-10-19", map[string]any{"payment_type": "auto"})
	addBill(t, app, "Curso", "2026-10-19", nil)
	addBill(t, app, "Atrasada", "2026-10-01", nil)
	weekly := newNotifier(t, app)
	weekly.run(t, at("2026-10-14", 10))
	got := runRoutine(app, http.DefaultClient, weekly, bills, at("2026-10-19", 6))
	weekly.running.Lock()
	bills.running.Lock()
	if got.Paid != 1 || !got.Bills || !got.Checking || len(got.Failed) != 0 {
		t.Errorf("got %+v", got)
	}
	texts := in.texts(t)
	slices.Sort(texts)
	if want := []string{"Earnport: 1 conta vence hoje.", "Earnport: 1 pendência.\nCNPJ · Despesas: 1"}; !slices.Equal(texts, want) {
		t.Errorf("texts = %q, want %q", texts, want)
	}
}

// A backup from before the notice had a setting turns it on, and one that has it restores it.
func TestImportKeepsTheBillsNotice(t *testing.T) {
	const old = `{"settings_invest": [{"id": "settings0000001", "notification_webhook_url": "https://example.com/hook"}]}`
	const off = `{"settings_invest": [{"id": "settings0000001", "notification_webhook_url": "https://example.com/hook", "bills_notice": "off"}]}`
	app := newTestApp(t)
	for _, c := range []struct{ mode, backup, want string }{
		{"overwrite", off, "off"}, {"append", old, "off"}, {"overwrite", old, ""},
	} {
		importAll(t, app, c.mode, c.backup)
		if s, err := notificationSettings(app); err != nil || s.GetString("bills_notice") != c.want {
			t.Errorf("%s: %v %v, want %q", c.mode, s, err, c.want)
		}
	}
}

// day is a clock that starts at an hour and only moves when told to.
type day struct {
	mu  sync.Mutex
	now time.Time
}

func (d *day) read() time.Time { d.mu.Lock(); defer d.mu.Unlock(); return d.now }
func (d *day) set(now time.Time) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.now = now
}

const quick = 10 * time.Millisecond // between tries, here

// retrying is a notifier that tries again soon, by its own clock, with one bill due and
// the webhook down.
func retrying(t *testing.T) (core.App, *inbox, *billsNotifier, *day) {
	t.Helper()
	app, in, n := billsApp(t)
	addBill(t, app, "Curso", "2026-10-15", nil)
	in.answer(http.StatusBadGateway)
	clock := &day{now: at("2026-10-15", 6)}
	n.every, n.clock = quick, clock.read
	return app, in, n, clock
}

func (in *inbox) count() int {
	in.mu.Lock()
	defer in.mu.Unlock()
	return len(in.bodies)
}

// recover brings the webhook back and forgets what it refused.
func (in *inbox) recover() {
	in.mu.Lock()
	defer in.mu.Unlock()
	in.status, in.bodies = http.StatusOK, nil
}

func (n *billsNotifier) waiting() bool {
	n.retryMu.Lock()
	defer n.retryMu.Unlock()
	return n.retry != nil
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); !ok(); time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("never happened: " + what)
		}
	}
}

// settle waits for the last try, and for some more time than another would take.
func (n *billsNotifier) settle(t *testing.T) {
	t.Helper()
	eventually(t, "no more tries", func() bool {
		n.running.Lock()
		defer n.running.Unlock()
		return !n.waiting()
	})
	time.Sleep(5 * quick)
}

func TestBillsNoticeRetriesDuringTheDay(t *testing.T) {
	app, in, n, _ := retrying(t)
	n.run(t, at("2026-10-15", 6))
	eventually(t, "more tries", func() bool { return in.count() >= 3 })
	in.recover()
	n.settle(t)
	in.expectTexts(t, "delivered once", "Earnport: 1 conta vence hoje.")
	if logged, _ := app.CountRecords("notifications_invest"); logged != 1 {
		t.Errorf("%d recorded", logged)
	}
	// A bill added later waits for a run: nothing is scanning.
	addBill(t, app, "Outro", "2026-10-15", nil)
	time.Sleep(5 * quick)
	in.expect(t, "no scan", 1)
}

func TestBillsNoticeRetriesOnlyThatDay(t *testing.T) {
	_, in, n, clock := retrying(t)
	n.every = 0 // an hour
	n.run(t, at("2026-10-15", 22))
	if !n.waiting() {
		t.Error("no try left for 23:00")
	}
	n.run(t, at("2026-10-15", 23))
	if n.waiting() {
		t.Error("a try left for the day after")
	}
	n.every = quick
	n.run(t, at("2026-10-15", 6))
	clock.set(at("2026-10-16", 0))
	time.Sleep(5 * quick)
	in.recover()
	time.Sleep(5 * quick)
	in.expect(t, "the day after", 0)
}

func TestBillsNoticeRetriesAFailedCheck(t *testing.T) {
	_, in, n, _ := retrying(t)
	in.recover()
	n.timeout = time.Nanosecond
	n.run(t, at("2026-10-15", 6))
	if !n.waiting() {
		t.Error("no try left")
	}
	n.running.Lock()
	n.timeout = time.Minute
	n.running.Unlock()
	// The try that found the lock taken, if one did, leaves it to who had it.
	n.run(t, at("2026-10-15", 7))
	n.settle(t)
	in.expect(t, "after the check", 1)
}

func TestBillsNoticeStopsWhenTurnedOff(t *testing.T) {
	for name, off := range map[string]map[string]any{"off": {"bills_notice": "off"}, "without a webhook": {"notification_webhook_url": ""}} {
		t.Run(name, func(t *testing.T) {
			app, in, n, _ := retrying(t)
			n.run(t, at("2026-10-15", 6))
			set(t, app, off)
			n.settle(t)
			in.recover()
			time.Sleep(5 * quick)
			in.expect(t, "turned off", 0)
		})
	}
}

// The tries, "Rodar agora" and a restart of the timer at the same moment deliver it once.
func TestBillsNoticeRetriesOneAtATime(t *testing.T) {
	_, in, n, _ := retrying(t)
	n.every = time.Millisecond
	var all sync.WaitGroup
	many := func() {
		for range 8 {
			all.Go(func() { _, _ = n.start(at("2026-10-15", 9)) })
		}
	}
	many()
	eventually(t, "tries", func() bool { return in.count() >= 3 })
	in.recover()
	many()
	all.Wait()
	n.settle(t)
	in.expect(t, "all at once", 1)
}

// Delivered and then not recorded, it is not sent again: only the record is tried.
func TestBillsNoticeDeliveredButNotRecorded(t *testing.T) {
	app, in, n, _ := retrying(t)
	in.recover()
	var mu sync.Mutex
	refused := 0
	broken := true
	app.OnRecordCreate("notifications_invest").BindFunc(func(e *core.RecordEvent) error {
		mu.Lock()
		defer mu.Unlock()
		if broken {
			refused++
			return errors.New("disk full")
		}
		return e.Next()
	})
	n.run(t, at("2026-10-15", 6))
	eventually(t, "more tries", func() bool { mu.Lock(); defer mu.Unlock(); return refused >= 3 })
	mu.Lock()
	broken = false
	mu.Unlock()
	n.settle(t)
	in.expect(t, "recorded late", 1)
	if logged, _ := app.CountRecords("notifications_invest"); logged != 1 {
		t.Errorf("%d recorded", logged)
	}
}

// The weekly notice is still tried again only by the routine.
func TestBillsRetryLeavesTheWeeklyNoticeAlone(t *testing.T) {
	app, in, n, clock := retrying(t)
	addBill(t, app, "Atrasada", "2026-10-01", nil)
	weekly := newNotifier(t, app)
	weekly.run(t, at("2026-10-08", 10))
	clock.set(at("2026-10-15", 7))
	runRoutine(app, http.DefaultClient, weekly, n, at("2026-10-15", 6))
	weekly.running.Lock()
	weekly.running.Unlock()
	eventually(t, "both refused, and the bills again", func() bool { return in.count() >= 4 })
	in.recover()
	n.settle(t)
	in.expectTexts(t, "the bills alone", "Earnport: 1 conta vence hoje.")
	weekly.run(t, at("2026-10-16", 6))
	in.expect(t, "the next routine", 2)
}

func TestBillsNoticeStopsWithTheApp(t *testing.T) {
	_, in, n, _ := retrying(t)
	ctx, stop := context.WithCancel(t.Context())
	n.ctx = ctx
	n.run(t, at("2026-10-15", 6))
	stop()
	n.running.Lock()
	n.running.Unlock()
	in.recover()
	time.Sleep(5 * quick)
	in.expect(t, "stopped", 0)
}

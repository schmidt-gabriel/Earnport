package api

import (
	"net/http"
	"slices"
	"testing"
	"time"
)

// An automatic service without an amount has nothing to register. It is told, and
// stops neither the other services nor the steps after it.
func TestRoutineGoesOnWithoutAnAmount(t *testing.T) {
	app := newTestApp(t)
	day := func(name string, amount float64) {
		add(t, app, "recurring_services", map[string]any{"name": name, "exp_day": 5, "default_amount": amount, "payment_type": "auto"})
	}
	day("Sem valor", 0)
	day("Internet", 99.9)
	add(t, app, "expenses", map[string]any{
		"date": "2026-10-01 12:00:00.000Z", "payee": "Curso", "category": "Outros", "amount": 10, "scheduled": true, "payment_type": "auto",
	})
	run := func(now time.Time) routineResult {
		return runRoutine(app, http.DefaultClient, newNotifier(t, app), newBillsNotifier(t, app), now)
	}

	if early := run(at("2026-10-04", 6)); early.Created != 0 || len(early.Skipped) != 0 {
		t.Errorf("before the due day: %+v", early)
	}
	got := run(at("2026-10-05", 6))
	if got.Created != 1 || !slices.Equal(got.Skipped, []string{"Sem valor"}) || len(got.Failed) != 0 {
		t.Errorf("got %+v", got)
	}
	posted, err := app.FindFirstRecordByData("expenses", "payee", "Internet")
	if err != nil || posted.GetFloat("amount") != 99.9 || posted.GetString("date")[:10] != "2026-10-05" {
		t.Errorf("Internet not registered: %v %v", posted, err)
	}
	if curso, _ := app.FindFirstRecordByData("expenses", "payee", "Curso"); !curso.GetBool("paid") {
		t.Error("the automatic expense was not paid")
	}
	// It keeps being told until it has an amount, or an expense of its own.
	if again := run(at("2026-10-06", 6)); again.Created != 0 || !slices.Equal(again.Skipped, []string{"Sem valor"}) {
		t.Errorf("the next day: %+v", again)
	}
}

// A webhook that is down fails its own step only.
func TestRoutineReportsTheWebhookApart(t *testing.T) {
	app := newTestApp(t)
	in := newInbox(t)
	in.answer(http.StatusInternalServerError)
	setWebhook(t, app, in.URL)
	addInvestment(t, app, "CDB Exemplo", 100, "2026-10-06 12:00:00.000Z")
	add(t, app, "recurring_services", map[string]any{"name": "Internet", "exp_day": 5, "default_amount": 50, "payment_type": "auto"})

	got := runRoutine(app, http.DefaultClient, newNotifier(t, app), newBillsNotifier(t, app), at("2026-10-05", 6))
	if got.Created != 1 || got.Notified != 0 || !slices.Equal(got.Failed, []string{"maturity"}) {
		t.Errorf("got %+v", got)
	}
	in.answer(http.StatusOK)
	if got := runRoutine(app, http.DefaultClient, newNotifier(t, app), newBillsNotifier(t, app), at("2026-10-05", 7)); got.Notified != 1 || len(got.Failed) != 0 {
		t.Errorf("after the webhook is back: %+v", got)
	}
}

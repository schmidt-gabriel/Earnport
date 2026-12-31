package api

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

// routineResult is what a run of the daily routine did, step by step.
type routineResult struct {
	Created  int      `json:"created"`  // expenses posted for automatic services
	Skipped  []string `json:"skipped"`  // automatic services due and without an amount
	Paid     int      `json:"paid"`     // automatic expenses marked as paid
	Notified int      `json:"notified"` // maturity notices delivered
	Checking bool     `json:"checking"` // the weekly check of what is pending began
	Bills    bool     `json:"bills"`    // the check of the bills about to fall due began
	Failed   []string `json:"failed"`   // steps with an error: register, pay, maturity, bills, pending
}

// runRoutine runs every step, whatever happens to the ones before it. The bills
// and the weekly check come last, so that they see what was just registered.
func runRoutine(app core.App, client *http.Client, weekly *pendingNotifier, bills *billsNotifier, now time.Time) routineResult {
	result := routineResult{Skipped: []string{}, Failed: []string{}}
	done := func(step string, err error) {
		if err != nil {
			app.Logger().Warn("daily routine step failed", "step", step, "err", err)
			result.Failed = append(result.Failed, step)
		}
	}
	var err error
	var skipped []string
	result.Created, skipped, err = autoRegisterAutoServices(app, now)
	result.Skipped = append(result.Skipped, skipped...)
	done("register", err)
	result.Paid, err = autoPayScheduledAutoExpenses(app, now)
	done("pay", err)
	result.Notified, err = notifyUpcomingMaturities(app, client, now)
	done("maturity", err)
	result.Bills, err = bills.start(now)
	done("bills", err)
	result.Checking, err = weekly.start(now)
	done("pending", err)
	return result
}

// expenseLabel is how an expense is named in logs: its payee, or the category
// for records saved before expenses had a payee of their own.
func expenseLabel(e *core.Record) string {
	if n := strings.TrimSpace(e.GetString("payee")); n != "" {
		return n
	}
	return e.GetString("category")
}

// autoPayScheduledAutoExpenses marks every future ("a pagar") expense with
// payment_type=auto as paid once its due date (the expense date) has arrived.
// This mirrors auto-debited recurring services, but for one-off expenses the
// user scheduled as automatic. Returns how many it paid; one that fails does not
// stop the others.
func autoPayScheduledAutoExpenses(app core.App, now time.Time) (int, error) {
	expenses, err := app.FindAllRecords("expenses", dbx.HashExp{"payment_type": "auto"})
	if err != nil {
		return 0, err
	}

	// Compare calendar dates only: an expense due today counts as due.
	today := now.Format("2006-01-02")
	paid := 0
	var failed []error
	for _, e := range expenses {
		if !e.GetBool("scheduled") || e.GetBool("paid") {
			continue // not a pending scheduled expense
		}
		if e.GetDateTime("date").Time().Format("2006-01-02") > today {
			continue // due date not reached yet
		}
		e.Set("paid", true)
		if err := app.Save(e); err != nil {
			failed = append(failed, fmt.Errorf("%s: %w", expenseLabel(e), err))
			continue
		}
		paid++
		app.Logger().Info("auto-paid scheduled expense", "expense", expenseLabel(e))
	}
	return paid, errors.Join(failed...)
}

// autoRegisterAutoServices posts the monthly expense for every recurring
// service marked payment_type=auto once its due day (this month) has arrived,
// unless a matching expense already exists. It mirrors clicking "Registrar" on
// the due date, so auto-debited bills record themselves. Runs on startup and
// daily via cron; only the current month is handled. Returns how many expenses
// it created and the services due that have no amount to register. One that fails
// does not stop the others.
func autoRegisterAutoServices(app core.App, now time.Time) (int, []string, error) {
	services, err := app.FindAllRecords("recurring_services", dbx.HashExp{"payment_type": "auto"})
	if err != nil {
		return 0, nil, err
	}
	if len(services) == 0 {
		return 0, nil, nil
	}

	ym := now.Format("2006-01")
	// Day 0 of next month is the last day of this one; clamp exp_day (e.g. 31
	// in a 30-day month) so it never spills into the following month.
	lastDay := time.Date(now.Year(), now.Month()+1, 0, 0, 0, 0, 0, now.Location()).Day()

	// Payees (and categories, how they matched before expenses had a payee)
	// already recorded and not still pending this month, so a service already
	// paid, by any route, is skipped.
	expenses, err := app.FindAllRecords("expenses")
	if err != nil {
		return 0, nil, err
	}
	done := map[string]bool{}
	mark := func(v string) {
		if v = strings.TrimSpace(v); v != "" {
			done[strings.ToUpper(v)] = true
		}
	}
	for _, e := range expenses {
		if e.GetDateTime("date").Time().Format("2006-01") != ym {
			continue
		}
		if e.GetBool("scheduled") && !e.GetBool("paid") {
			continue // a future expense not yet paid does not count
		}
		mark(e.GetString("payee"))
		mark(e.GetString("category"))
	}

	expCol, err := app.FindCollectionByNameOrId("expenses")
	if err != nil {
		return 0, nil, err
	}

	created := 0
	var skipped []string
	var failed []error
	for _, s := range services {
		day := s.GetInt("exp_day")
		if day > lastDay {
			day = lastDay
		}
		if now.Day() < day {
			continue // due date not reached yet this month
		}
		name := s.GetString("name")
		if done[strings.ToUpper(strings.TrimSpace(name))] {
			continue
		}
		if s.GetFloat("default_amount") <= 0 {
			skipped = append(skipped, name)
			app.Logger().Warn("automatic service without an amount", "service", name)
			continue
		}
		// A service without its own category names the category after itself,
		// which is what every expense did before they had a payee.
		category := strings.TrimSpace(s.GetString("category"))
		if category == "" {
			category = name
		}

		exp := core.NewRecord(expCol)
		exp.Set("date", time.Date(now.Year(), now.Month(), day, 12, 0, 0, 0, now.Location()))
		exp.Set("payee", name)
		exp.Set("category", category)
		exp.Set("amount", s.GetFloat("default_amount"))
		exp.Set("payment_type", "auto")
		exp.Set("paid", true)
		exp.Set("scheduled", false)
		if err := app.Save(exp); err != nil {
			failed = append(failed, fmt.Errorf("%s: %w", name, err))
			continue
		}
		mark(name)
		mark(category)
		created++
		app.Logger().Info("auto-registered recurring service", "service", name)
	}
	return created, skipped, errors.Join(failed...)
}

package api

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"earnport/backend/internal/pending"
)

const (
	billsEvent = "bills.due"
	billsKey   = "bill:"
	billsHour  = 6         // when the daily routine runs
	billsRetry = time.Hour // between the tries of a day, after one that failed
)

// billsNotice is the JSON body of the notice of the company bills about to fall due. Like
// the weekly one it only counts: never a name or an amount.
type billsNotice struct {
	Event   string        `json:"event"`
	Text    string        `json:"text"`
	Total   int           `json:"total"`
	URL     string        `json:"url"` // of the page that lists them, "" when the app's address is not set
	Moments []billsMoment `json:"moments"`
}

type billsMoment struct {
	Days  int `json:"days"` // until they are due
	Count int `json:"count"`
}

// newBillsNotice words the notice of bills that come by moment, the first due first.
func newBillsNotice(bills []pending.Bill, address string) billsNotice {
	n := billsNotice{Event: billsEvent, Total: len(bills), URL: address}
	for _, b := range bills {
		if last := len(n.Moments) - 1; last >= 0 && n.Moments[last].Days == b.Days {
			n.Moments[last].Count++
		} else {
			n.Moments = append(n.Moments, billsMoment{Days: b.Days, Count: 1})
		}
	}
	var parts []string
	for i, m := range n.Moments {
		noun, verb, when := " conta", "vence", "hoje"
		if m.Count > 1 {
			noun, verb = " contas", "vencem"
		}
		if i > 0 {
			noun = "" // said once
		}
		if m.Days > 0 {
			when = fmt.Sprintf("em %d dias", m.Days)
		}
		parts = append(parts, fmt.Sprintf("%d%s %s %s", m.Count, noun, verb, when))
	}
	n.Text = "Earnport: " + strings.Join(parts, ", ") + "."
	if n.URL != "" {
		n.Text += "\n" + n.URL
	}
	return n
}

// billKey is of one bill at one moment. The due date is in it, so that a bill moved to
// another day, or the same service the month after, is announced again.
func billKey(b pending.Bill) string {
	return fmt.Sprintf("%s%s:%s:%d", billsKey, b.Key, b.Date, b.Days)
}

// billsNotifier announces the company bills due today and in 3 days, in one message. Each
// one announced is kept in notifications_invest, so any number of runs tells it once.
// Only a failure leaves a timer behind, to try again while the day lasts.
type billsNotifier struct {
	app     core.App
	client  *http.Client
	timeout time.Duration
	ctx     context.Context // done when the app stops
	running sync.Mutex      // held from start until the check it began is over

	unrecorded []string // keys delivered and not recorded yet; under running

	every   time.Duration    // billsRetry when zero
	clock   func() time.Time // time.Now when nil
	retryMu sync.Mutex
	retry   *time.Timer // the next try, nil when there is none
}

// start begins the check of the day in the background, as it takes seconds, unless it is
// already running, it is not 06:00 yet or the notice is off. Returns whether it began.
func (n *billsNotifier) start(now time.Time) (bool, error) {
	if n.ctx.Err() != nil || now.Hour() < billsHour || !n.running.TryLock() {
		return false, nil
	}
	settings, err := notificationSettings(n.app)
	if err != nil || settings == nil || webhookURL(settings) == "" || settings.GetString("bills_notice") == "off" {
		n.schedule(now, err != nil)
		n.running.Unlock()
		return false, err
	}
	go func() {
		defer n.running.Unlock()
		err := n.send(now, settings)
		if err != nil {
			n.app.Logger().Error("bills notice failed", "err", err)
		}
		n.schedule(now, err != nil)
	}()
	return true, nil
}

// schedule leaves the next try for a run that failed, unless the day is over by then, and
// none for one that did not. There is a single timer, whoever started the runs: it starts
// one as they do, reading the settings again.
func (n *billsNotifier) schedule(now time.Time, failed bool) {
	n.retryMu.Lock()
	defer n.retryMu.Unlock()
	if n.retry != nil {
		n.retry.Stop()
		n.retry = nil
	}
	every := cmp.Or(n.every, billsRetry)
	day := now.Format(time.DateOnly)
	if !failed || n.ctx.Err() != nil || now.Add(every).Format(time.DateOnly) != day {
		return
	}
	var timer *time.Timer
	timer = time.AfterFunc(every, func() {
		n.retryMu.Lock()
		current := n.retry == timer // not replaced while it fired
		n.retryMu.Unlock()
		now := time.Now()
		if n.clock != nil {
			now = n.clock()
		}
		if !current || now.Format(time.DateOnly) != day {
			return
		}
		if _, err := n.start(now); err != nil {
			n.app.Logger().Error("bills notice failed", "err", err)
		}
	})
	n.retry = timer
}

// send posts the bills not announced yet. They are only recorded once delivered, so the
// next try of the day tells them; on another day they are no longer due then.
func (n *billsNotifier) send(now time.Time, settings *core.Record) error {
	if err := n.record(); err != nil {
		return err // what was delivered would go out again
	}
	ctx, cancel := context.WithTimeout(n.ctx, n.timeout)
	defer cancel()
	due, err := pending.Bills(ctx, n.app, now.Format("2006-01-02"), func(year int) (any, error) {
		return assess(n.app, year, now, true)
	})
	if n.ctx.Err() != nil {
		return nil // stopping: the next start takes it from here
	}
	if err != nil {
		return err
	}
	var bills []pending.Bill
	for _, b := range due.Bills {
		told, err := n.app.CountRecords("notifications_invest", dbx.HashExp{"key": billKey(b)})
		if err != nil {
			return err
		}
		if told == 0 {
			bills = append(bills, b)
		}
	}
	if len(bills) == 0 {
		return nil
	}
	address := settings.GetString("app_url")
	if address != "" {
		address += due.Route
	}
	if err := postWebhook(n.client, webhookURL(settings), newBillsNotice(bills, address)); err != nil {
		return err
	}
	n.app.Logger().Info("sent bills notice", "bills", len(bills))
	for _, b := range bills {
		n.unrecorded = append(n.unrecorded, billKey(b))
	}
	return n.record()
}

// record keeps what was delivered from being told again. What it cannot write stays for
// the next try.
func (n *billsNotifier) record() error {
	if len(n.unrecorded) == 0 {
		return nil
	}
	err := n.app.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCollectionByNameOrId("notifications_invest")
		if err != nil {
			return err
		}
		for _, key := range n.unrecorded {
			entry := core.NewRecord(col)
			entry.Set("key", key)
			entry.Set("event", billsEvent)
			if err := tx.Save(entry); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil {
		n.unrecorded = nil
	}
	return err
}

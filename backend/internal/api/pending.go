package api

import (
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
	pendingEvent       = "pending.weekly"
	pendingFailedEvent = "pending.failed"
	pendingKey         = "pending:"
	pendingHour        = 6 // of Monday, when the daily routine runs
	pendingTimeout     = 60 * time.Second
)

// pendingNotice is the JSON body of the weekly notice. It only counts: no name, date
// or amount of what is pending ever goes in it.
type pendingNotice struct {
	Event string        `json:"event"`
	Text  string        `json:"text"`
	Total int           `json:"total"`
	URL   string        `json:"url"` // of the list, "" when the app's address is not set
	Pages []pendingPage `json:"pages"`
}

type pendingPage struct {
	Side string `json:"side"`
	pending.Page
}

// newPendingNotice words the notice. The link leads to the first side with items.
func newPendingNotice(sides []pending.Side, appURL string) pendingNotice {
	n := pendingNotice{Event: pendingEvent, Pages: []pendingPage{}}
	var lines []string
	for _, side := range sides {
		for _, p := range side.Pages {
			if n.Total == 0 && appURL != "" {
				n.URL = appURL + side.Route
			}
			n.Total += p.Count
			n.Pages = append(n.Pages, pendingPage{Side: side.Name, Page: p})
			lines = append(lines, fmt.Sprintf("%s · %s: %d", side.Name, p.Page, p.Count))
		}
	}
	noun := "pendências"
	if n.Total == 1 {
		noun = "pendência"
	}
	lines = append([]string{fmt.Sprintf("Earnport: %d %s.", n.Total, noun)}, lines...)
	if n.URL != "" {
		lines = append(lines, n.URL)
	}
	n.Text = strings.Join(lines, "\n")
	return n
}

// samplePending is what the "Testar" button shows, with invented numbers.
var samplePending = []pending.Side{
	{Name: "CNPJ", Route: "/pj/pendencias", Pages: []pending.Page{{Page: "Despesas", Count: 7}, {Page: "Conta", Count: 4}}},
	{Name: "CPF", Route: "/pf/pendencias", Pages: []pending.Page{{Page: "Cartão", Count: 1}}},
}

// pendingWeek names the ISO week of a day, which starts on Monday.
func pendingWeek(day time.Time) string {
	year, week := day.ISOWeek()
	return fmt.Sprintf("%s%d-W%02d", pendingKey, year, week)
}

// pendingNotifier sends the weekly notice of what is pending. The week it last dealt
// with is kept in notifications_invest, so any number of runs sends it once.
type pendingNotifier struct {
	app     core.App
	client  *http.Client
	timeout time.Duration
	ctx     context.Context // done when the app stops
	running sync.Mutex      // held from start until the check it began is over
}

// start begins the check of the week in the background, as it takes seconds, unless
// it is already running or there is none to make. Returns whether it began.
func (n *pendingNotifier) start(now time.Time) (bool, error) {
	if !n.running.TryLock() {
		return false, nil
	}
	settings, err := n.due(now)
	if settings == nil {
		n.running.Unlock()
		return false, err
	}
	go func() {
		defer n.running.Unlock()
		if err := n.send(now, settings); err != nil {
			n.app.Logger().Warn("pending notice failed", "err", err)
		}
	}()
	return true, nil
}

// due returns the settings when this week's notice is still to be sent, else nil. It
// is due from Monday 06:00 until it goes out, whenever the server is on. A week that
// was already going when the app was installed, or that finds the notice off or without
// a webhook, is let go: turning it on takes effect on the next Monday.
func (n *pendingNotifier) due(now time.Time) (*core.Record, error) {
	week := pendingWeek(now)
	early := now.Weekday() == time.Monday && now.Hour() < pendingHour

	known, err := n.app.FindRecordsByFilter("notifications_invest", "key ~ {:key}", "", 0, 0, dbx.Params{"key": pendingKey + "%"})
	if err != nil {
		return nil, err
	}
	for _, r := range known {
		if r.GetString("key") == week {
			return nil, nil
		}
	}
	if len(known) == 0 {
		if early {
			week = pendingWeek(now.AddDate(0, 0, -7))
		}
		return nil, n.done(week, pendingEvent)
	}
	if early {
		return nil, nil
	}
	settings, err := notificationSettings(n.app)
	if err != nil {
		return nil, err
	}
	if settings == nil || webhookURL(settings) == "" || settings.GetString("pending_notice") == "off" {
		return nil, n.done(week, pendingEvent)
	}
	return settings, nil
}

// send makes the check and posts its notice, or that it could not be made. A notice
// that was not delivered leaves the week open for the next run.
func (n *pendingNotifier) send(now time.Time, settings *core.Record) error {
	sides, err := n.check(now, settings.GetString("pending_notice_side"))
	if n.ctx.Err() != nil {
		return nil // stopping: the next start takes it from here
	}
	event := pendingEvent
	var body any
	if err != nil {
		n.app.Logger().Error("pending check failed", "err", err)
		event = pendingFailedEvent
		body = map[string]string{"event": event, "text": "Não foi possível conferir as pendências."}
	} else if notice := newPendingNotice(sides, settings.GetString("app_url")); notice.Total > 0 {
		body = notice
	}
	if body != nil {
		if err := postWebhook(n.client, webhookURL(settings), body); err != nil {
			return err
		}
		n.app.Logger().Info("sent pending notice", "event", event)
	}
	return n.done(pendingWeek(now), event)
}

func (n *pendingNotifier) check(now time.Time, only string) ([]pending.Side, error) {
	ctx, cancel := context.WithTimeout(n.ctx, n.timeout)
	defer cancel()
	var sides []pending.Side
	for _, side := range []string{"pj", "pf"} {
		if (only == "pj" || only == "pf") && only != side {
			continue
		}
		found, err := pending.Check(ctx, n.app, side, now.Format("2006-01-02"))
		if err != nil {
			return nil, fmt.Errorf("%s: %w", side, err)
		}
		sides = append(sides, found)
	}
	return sides, nil
}

// done records the week as dealt with, in place of the ones before it.
func (n *pendingNotifier) done(week, event string) error {
	return n.app.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCollectionByNameOrId("notifications_invest")
		if err != nil {
			return err
		}
		if _, err := tx.DB().Delete(col.Name, dbx.NewExp("key LIKE {:key}", dbx.Params{"key": pendingKey + "%"})).Execute(); err != nil {
			return err
		}
		entry := core.NewRecord(col)
		entry.Set("key", week)
		entry.Set("event", event)
		return tx.Save(entry)
	})
}

// notificationSettings returns the record the app shows in Config, nil when there is none.
func notificationSettings(app core.App) (*core.Record, error) {
	records, err := app.FindRecordsByFilter("settings_invest", "", "-updated", 1, 0)
	if err != nil || len(records) == 0 {
		return nil, err
	}
	return records[0], nil
}

func webhookURL(settings *core.Record) string {
	return strings.TrimSpace(settings.GetString("notification_webhook_url"))
}

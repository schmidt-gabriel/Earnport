package api

import (
	"context"
	"net/http"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"

	"earnport/backend/internal/bcb"
)

const ratesManual = "manual" // of `rates_mode`; anything else is automatic

// referenceRates are the ones of Config > Taxas, by the name of their fields.
var referenceRates = []struct {
	name   string
	series bcb.Series
}{{"cdi", bcb.CDI}, {"ipca", bcb.IPCA}, {"selic", bcb.Selic}}

// ratesResult is what a run did. Neither list has a rate already read today.
type ratesResult struct {
	Off     bool     `json:"off"` // the rates are typed: nothing was asked
	Updated []string `json:"updated"`
	Failed  []string `json:"failed"` // they keep the last value
}

// ratesUpdater reads the reference rates from Banco Central, each at most once a day
// when it goes well and once per run when it does not.
type ratesUpdater struct {
	app     core.App
	client  *bcb.Client
	ctx     context.Context // done when the app stops
	running sync.Mutex
}

// update asks for the rates not read yet today, all at once, so that a slow one does
// not hold the others. What the owner typed is never written: only the columns of
// Banco Central are, straight to the table, so that a form saved meanwhile stays too.
func (u *ratesUpdater) update(now time.Time) (ratesResult, error) {
	u.running.Lock()
	defer u.running.Unlock()
	result := ratesResult{Updated: []string{}, Failed: []string{}}
	if u.ctx.Err() != nil {
		return result, nil
	}
	settings, err := notificationSettings(u.app)
	if err != nil || settings == nil {
		return result, err
	}
	if settings.GetString("rates_mode") == ratesManual {
		result.Off = true
		return result, nil
	}

	// A calendar day at noon, like every date of the app.
	noon := func(day string) string { return day + " 12:00:00.000Z" }
	today := now.Format(time.DateOnly)
	rates := make([]bcb.Rate, len(referenceRates))
	errs := make([]error, len(referenceRates))
	asked := make([]bool, len(referenceRates))
	var wg sync.WaitGroup
	for i, r := range referenceRates {
		if settings.GetString("bcb_"+r.name+"_at") == noon(today) {
			continue
		}
		asked[i] = true
		wg.Go(func() { rates[i], errs[i] = u.client.Latest(u.ctx, r.series, now) })
	}
	wg.Wait()
	if u.ctx.Err() != nil {
		return result, nil // stopping: the next start takes it from here
	}

	fields := dbx.Params{}
	for i, r := range referenceRates {
		if !asked[i] {
			continue
		}
		if errs[i] != nil {
			u.app.Logger().Warn("reference rate not updated", "rate", r.name, "err", errs[i])
			result.Failed = append(result.Failed, r.name)
			if settings.GetString("bcb_"+r.name+"_at") == "" && settings.GetString("bcb_waiting_since") == "" {
				fields["bcb_waiting_since"] = noon(today)
			}
			continue
		}
		result.Updated = append(result.Updated, r.name)
		fields["bcb_"+r.name] = rates[i].Value
		fields["bcb_"+r.name+"_date"] = noon(rates[i].Date)
		fields["bcb_"+r.name+"_at"] = noon(today)
	}
	if len(fields) == 0 {
		return result, nil
	}
	_, err = u.app.DB().Update("settings_invest", fields, dbx.HashExp{"id": settings.Id}).Execute()
	return result, err
}

// start updates in the background: Banco Central being slow holds nothing back.
func (u *ratesUpdater) start() {
	go func() {
		if _, err := u.update(time.Now()); err != nil {
			u.app.Logger().Warn("reference rates not updated", "err", err)
		}
	}()
}

// registerRates updates the reference rates once the server is up, every day and on demand.
func registerRates(app core.App) {
	stopping, stop := context.WithCancel(context.Background())
	u := &ratesUpdater{app: app, client: bcb.NewClient(), ctx: stopping}
	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		stop()
		u.running.Lock() // until one under way is over
		defer u.running.Unlock()
		return e.Next()
	})
	app.Cron().MustAdd("referenceRates", "0 6 * * *", u.start)
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		// POST /api/invest/rates/update
		// Always answers 200 with what was done (ratesResult), Banco Central down included.
		e.Router.POST("/api/invest/rates/update", func(re *core.RequestEvent) error {
			result, err := u.update(time.Now())
			if err != nil {
				return err
			}
			return re.JSON(http.StatusOK, result)
		}).Bind(apis.RequireAuth())
		if err := e.Next(); err != nil {
			return err
		}
		u.start() // after the settings of a new database are created, also on this event
		return nil
	})
}

// Package api wires custom HTTP endpoints on top of PocketBase.
package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"

	"earnport/backend/internal/fx"
	"earnport/backend/internal/tax"
)

// quoteCache holds the last quote AwesomeAPI returned, so a transient outage
// degrades to a slightly old rate instead of an error.
type quoteCache struct {
	mu    sync.RWMutex
	quote fx.Quote
	ok    bool
}

func (c *quoteCache) set(q fx.Quote) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.quote, c.ok = q, true
}

// get returns the cached quote flagged as stale, and whether one was stored.
func (c *quoteCache) get() (fx.Quote, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	q := c.quote
	q.Stale = true
	return q, c.ok
}

// Register binds all custom routes to the app.
func Register(app core.App) {
	fxClient := fx.NewClient()
	latestFX := &quoteCache{}

	webhookClient := &http.Client{Timeout: 10 * time.Second}

	// Auto-debited items record themselves on their due date: recurring services
	// post their monthly expense, and expenses the user scheduled as automatic
	// get marked paid. The same pass announces fixed-income positions close to
	// maturity on the investment webhook. Catch up once at startup, then check daily.
	// The weekly count of what is pending comes last, in the background, so that it
	// sees what was just registered.
	stopping, stop := context.WithCancel(context.Background())
	weekly := &pendingNotifier{app: app, client: webhookClient, timeout: pendingTimeout, ctx: stopping}
	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		stop()
		// A notice being delivered still has to be recorded.
		weekly.running.Lock()
		weekly.running.Unlock()
		return e.Next()
	})
	var routine sync.Mutex // startup, cron and "Rodar agora" take turns
	runAutoRegister := func() {
		routine.Lock()
		defer routine.Unlock()
		if _, err := autoRegisterAutoServices(app); err != nil {
			app.Logger().Warn("auto-register services failed", "err", err)
		}
		if _, err := autoPayScheduledAutoExpenses(app); err != nil {
			app.Logger().Warn("auto-pay expenses failed", "err", err)
		}
		if _, err := notifyUpcomingMaturities(app, webhookClient, time.Now()); err != nil {
			app.Logger().Warn("maturity notices failed", "err", err)
		}
		if _, err := weekly.start(time.Now()); err != nil {
			app.Logger().Warn("pending notice failed", "err", err)
		}
	}
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		runAutoRegister()
		return e.Next()
	})
	app.Cron().SetTimezone(time.Local) // it is UTC otherwise
	app.Cron().MustAdd("autoRegister", "0 6 * * *", runAutoRegister)

	registerCopies(app)

	app.OnServe().Bind(&hook.Handler[*core.ServeEvent]{
		Func: func(e *core.ServeEvent) error {
			// GET /api/tax/compute?year=2026
			// Returns the quarterly IRPJ/CSLL assessment computed from the
			// imports of the given year, using the rates stored in settings.
			// It locks the quarters already due, unless called with preview=true.
			e.Router.GET("/api/tax/compute", func(re *core.RequestEvent) error {
				return computeTax(app, re)
			}).Bind(apis.RequireAuth())

			// POST /api/tax/lock   {year, quarter} -> freeze the quarter's value
			// POST /api/tax/unlock {year, quarter} -> reopen it for correction
			e.Router.POST("/api/tax/lock", func(re *core.RequestEvent) error {
				return setLock(app, re, true)
			}).Bind(apis.RequireAuth())
			e.Router.POST("/api/tax/unlock", func(re *core.RequestEvent) error {
				return setLock(app, re, false)
			}).Bind(apis.RequireAuth())

			// POST /api/maintenance/auto-register
			// Runs the auto-register routine on demand (same as the daily cron):
			// posts expenses for any due auto-debited service, marks due
			// scheduled auto expenses as paid, sends pending maturity notices and
			// starts the weekly check of what is pending, if still to be made.
			// Returns {created, paid, notified, checking}.
			e.Router.POST("/api/maintenance/auto-register", func(re *core.RequestEvent) error {
				routine.Lock()
				defer routine.Unlock()
				created, err := autoRegisterAutoServices(app)
				if err != nil {
					return apis.NewApiError(http.StatusInternalServerError, "auto-register failed", err)
				}
				paid, err := autoPayScheduledAutoExpenses(app)
				if err != nil {
					return apis.NewApiError(http.StatusInternalServerError, "auto-pay failed", err)
				}
				notified, err := notifyUpcomingMaturities(app, webhookClient, time.Now())
				if err != nil {
					return apis.NewApiError(http.StatusBadGateway, "maturity notices failed", err)
				}
				checking, err := weekly.start(time.Now())
				if err != nil {
					return apis.NewApiError(http.StatusInternalServerError, "pending notice failed", err)
				}
				return re.JSON(http.StatusOK, map[string]any{"created": created, "paid": paid, "notified": notified, "checking": checking})
			}).Bind(apis.RequireAuth())

			// POST /api/invest/notifications/test {url, app_url}
			// Sends a sample notice to the given webhook URL (the one typed in
			// Notificações, saved or not) and reports whether it was accepted.
			e.Router.POST("/api/invest/notifications/test", func(re *core.RequestEvent) error {
				var body struct {
					URL    string `json:"url"`
					AppURL string `json:"app_url"`
				}
				if err := json.NewDecoder(re.Request.Body).Decode(&body); err != nil {
					return apis.NewBadRequestError("invalid body", err)
				}
				if err := sendTestNotice(webhookClient, strings.TrimSpace(body.URL), body.AppURL); err != nil {
					return apis.NewApiError(http.StatusBadGateway, err.Error(), err)
				}
				return re.NoContent(http.StatusNoContent)
			}).Bind(apis.RequireAuth())

			// GET /api/fx/usd-brl?date=YYYY-MM-DD (date optional => latest)
			// Returns the USD/BRL exchange rate, used to pre-fill imports.
			e.Router.GET("/api/fx/usd-brl", func(re *core.RequestEvent) error {
				date := re.Request.URL.Query().Get("date")
				quote, err := fxClient.Fetch(re.Request.Context(), date)
				if err != nil {
					// The current rate is informational, so an AwesomeAPI outage
					// falls back to the last one we saw rather than blanking the
					// Overview card. A dated lookup has no safe fallback: it feeds
					// a stored amount, so it must fail loudly.
					if date == "" {
						if cached, ok := latestFX.get(); ok {
							app.Logger().Warn("fx upstream failed, serving cached quote", "err", err)
							return re.JSON(http.StatusOK, cached)
						}
					}
					return apis.NewApiError(http.StatusBadGateway, "could not fetch exchange rate", err)
				}
				if date == "" {
					latestFX.set(quote)
				}
				return re.JSON(http.StatusOK, quote)
			}).Bind(apis.RequireAuth())

			// Data export (CSV per collection + full JSON backup).
			registerExportRoutes(app, e)
			registerImportRoutes(app, e)
			registerCardRoutes(app, e)
			registerAccountRoutes(app, e)

			return e.Next()
		},
	})
}

type computeResponse struct {
	Year      int          `json:"year"`
	Params    tax.Params   `json:"params"`
	Quarters  []quarterOut `json:"quarters"`
	YearTotal float64      `json:"year_total"`
}

func computeTax(app core.App, re *core.RequestEvent) error {
	year, err := strconv.Atoi(re.Request.URL.Query().Get("year"))
	if err != nil || year < 2000 || year > 2100 {
		return apis.NewBadRequestError("invalid 'year' parameter", nil)
	}

	params, err := loadParams(app)
	if err != nil {
		return err
	}

	preview := re.Request.URL.Query().Get("preview") == "true"
	quarters, err := enrichYear(app, year, params, time.Now(), preview)
	if err != nil {
		return err
	}

	total := 0.0
	for _, q := range quarters {
		total += q.Total
	}

	return re.JSON(http.StatusOK, computeResponse{
		Year:      year,
		Params:    params,
		Quarters:  quarters,
		YearTotal: total,
	})
}

type lockPayload struct {
	Year    int `json:"year"`
	Quarter int `json:"quarter"`
}

// setLock freezes (locked=true) or reopens (locked=false) a quarter.
func setLock(app core.App, re *core.RequestEvent, locked bool) error {
	var p lockPayload
	if err := json.NewDecoder(re.Request.Body).Decode(&p); err != nil {
		return apis.NewBadRequestError("invalid body", err)
	}
	if p.Year < 2000 || p.Year > 2100 || p.Quarter < 1 || p.Quarter > 4 {
		return apis.NewBadRequestError("invalid year/quarter", nil)
	}

	params, err := loadParams(app)
	if err != nil {
		return err
	}
	// Compute a fresh snapshot for the requested quarter.
	quarters, err := enrichYear(app, p.Year, params, time.Now(), false)
	if err != nil {
		return err
	}
	if err := saveSnapshot(app, p.Year, quarters[p.Quarter-1].QuarterResult, locked); err != nil {
		return err
	}
	return re.JSON(http.StatusOK, map[string]any{"year": p.Year, "quarter": p.Quarter, "locked": locked})
}

// loadParams reads the tax rates from the singleton settings record.
func loadParams(app core.App) (tax.Params, error) {
	rec, err := app.FindFirstRecordByFilter("settings", "id != ''")
	if err != nil {
		return tax.Params{}, err
	}
	return tax.Params{
		IRPJPresumptionReduced:  rec.GetFloat("irpj_presumption_reduced"),
		IRPJPresumptionStandard: rec.GetFloat("irpj_presumption_standard"),
		IRPJReducedAnnualLimit:  rec.GetFloat("irpj_reduced_annual_limit"),
		IRPJRate:                rec.GetFloat("irpj_rate"),
		IRPJAdicionalRate:       rec.GetFloat("irpj_adicional_rate"),
		IRPJAdicionalThreshold:  rec.GetFloat("irpj_adicional_threshold"),
		CSLLPresumption:         rec.GetFloat("csll_presumption"),
		CSLLRate:                rec.GetFloat("csll_rate"),
	}, nil
}

// revenueByQuarter sums imports.amount_brl grouped by the quarter of convert_day.
func revenueByQuarter(app core.App, year int) ([4]float64, error) {
	var revenue [4]float64

	records, err := app.FindAllRecords("imports")
	if err != nil {
		return revenue, err
	}

	for _, r := range records {
		d := r.GetDateTime("convert_day").Time()
		if d.Year() != year {
			continue
		}
		q := (int(d.Month()) - 1) / 3 // 0..3
		revenue[q] += r.GetFloat("amount_brl")
	}

	return revenue, nil
}

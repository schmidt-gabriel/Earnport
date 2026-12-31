package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"earnport/backend/internal/bcb"
)

// central is a Banco Central that answers each series with what it is told to.
type central struct {
	mu      sync.Mutex
	answers map[string]string // by code; a missing one is a 500
	calls   int
}

func (c *central) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.calls++
	for code, body := range c.answers {
		if strings.Contains(r.URL.Path, "sgs."+code+"/") {
			_, _ = w.Write([]byte(body))
			return
		}
	}
	w.WriteHeader(http.StatusInternalServerError)
}

func (c *central) set(answers map[string]string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.answers, c.calls = answers, 0
}

func answerOf(day string, value float64) string {
	return fmt.Sprintf(`[{"data":"%s","valor":"%.2f"}]`, day, value)
}

func TestReferenceRates(t *testing.T) {
	app := newTestApp(t)
	if err := EnsureSettings(app); err != nil {
		t.Fatal(err)
	}
	typed := map[string]any{"cdi_rate": 14.9, "ipca_rate": 4.5, "ipca_rate_set": true, "cdi_typed_at": "2026-03-12 12:00:00.000Z"}
	set(t, app, typed)
	fake := &central{}
	srv := httptest.NewServer(fake)
	defer srv.Close()
	client := bcb.NewClient()
	client.BaseURL = srv.URL
	u := &ratesUpdater{app: app, client: client, ctx: t.Context()}

	run := func(when, day string, updated, failed []string, calls int) {
		t.Helper()
		got, err := u.update(at(day, 6))
		if err != nil || !slices.Equal(got.Updated, updated) || !slices.Equal(got.Failed, failed) || fake.calls != calls {
			t.Errorf("%s: %+v after %d calls, %v", when, got, fake.calls, err)
		}
		fake.calls = 0
	}
	stored := func(when string, want map[string]string) {
		t.Helper()
		r, err := notificationSettings(app)
		if err != nil {
			t.Fatal(err)
		}
		for name, value := range want {
			if got := r.GetString(name); got != value {
				t.Errorf("%s: %s = %q, want %q", when, name, got, value)
			}
		}
		if r.GetFloat("cdi_rate") != 14.9 || r.GetFloat("ipca_rate") != 4.5 || !r.GetBool("ipca_rate_set") || r.GetString("cdi_typed_at")[:10] != "2026-03-12" {
			t.Errorf("%s: what was typed changed", when)
		}
	}
	all := []string{"cdi", "ipca", "selic"}
	none := []string{}

	run("down from the start", "2026-10-14", none, all, 3)
	stored("down from the start", map[string]string{"bcb_cdi_at": "", "bcb_waiting_since": "2026-10-14 12:00:00.000Z"})

	good := map[string]string{"4389": answerOf("14/10/2026", 13.65), "13522": answerOf("01/09/2026", 4.82), "432": answerOf("15/10/2026", 13.75)}
	fake.set(good)
	run("good", "2026-10-15", all, none, 3)
	first := map[string]string{
		"bcb_cdi": "13.65", "bcb_cdi_date": "2026-10-14 12:00:00.000Z", "bcb_cdi_at": "2026-10-15 12:00:00.000Z",
		"bcb_ipca": "4.82", "bcb_ipca_date": "2026-09-01 12:00:00.000Z",
		"bcb_selic": "13.75", "bcb_selic_at": "2026-10-15 12:00:00.000Z",
	}
	stored("good", first)
	run("again on the day", "2026-10-15", none, none, 0)

	fake.set(map[string]string{"4389": "<html>", "13522": answerOf("01/09/2026", 482), "432": "[]"})
	run("nonsense", "2026-10-16", none, all, 3)
	stored("nonsense", first)

	fake.set(map[string]string{"4389": answerOf("16/10/2026", 13.4)})
	run("only one", "2026-10-17", []string{"cdi"}, []string{"ipca", "selic"}, 3)
	first["bcb_cdi"], first["bcb_cdi_date"], first["bcb_cdi_at"] = "13.4", "2026-10-16 12:00:00.000Z", "2026-10-17 12:00:00.000Z"
	stored("only one", first)

	set(t, app, map[string]any{"rates_mode": ratesManual})
	fake.set(good)
	if got, err := u.update(at("2026-10-18", 6)); err != nil || !got.Off || fake.calls != 0 {
		t.Errorf("off: %+v after %d calls, %v", got, fake.calls, err)
	}
	stored("off", first)
}

// A Banco Central that never answers does not hold whoever starts the update.
func TestReferenceRatesInTheBackground(t *testing.T) {
	app := newTestApp(t)
	if err := EnsureSettings(app); err != nil {
		t.Fatal(err)
	}
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-release }))
	defer srv.Close()
	client := bcb.NewClient()
	client.BaseURL = srv.URL
	client.HTTP.Timeout = 300 * time.Millisecond
	u := &ratesUpdater{app: app, client: client, ctx: t.Context()}
	began := time.Now()
	u.start()
	if took := time.Since(began); took > 100*time.Millisecond {
		t.Errorf("took %v", took)
	}
	got, err := u.update(time.Now()) // whichever comes first, both give up
	close(release)
	if err != nil || len(got.Failed) != 3 {
		t.Errorf("got %+v, %v", got, err)
	}
	u.running.Lock()
	defer u.running.Unlock()
}

// A backup from before the automatic rates has none of their fields: it goes in, and
// the rates it brings are the typed ones, in automatic mode.
func TestImportBeforeAutomaticRates(t *testing.T) {
	app := newTestApp(t)
	mustImport(t, app, "overwrite", `{"settings_invest": [{"id": "oldsettings0001", "cdi_rate": 14.9, "ipca_rate": 4.5, "ipca_rate_set": true}]}`)
	r, err := notificationSettings(app)
	if err != nil || r == nil {
		t.Fatal(r, err)
	}
	if r.GetFloat("cdi_rate") != 14.9 || r.GetFloat("ipca_rate") != 4.5 || r.GetString("rates_mode")+r.GetString("bcb_cdi_at")+r.GetString("cdi_typed_at") != "" {
		t.Errorf("got %v", r)
	}
	// One of today brings everything back.
	mustImport(t, app, "overwrite", `{"settings_invest": [{"id": "newsettings0001", "cdi_rate": 14.9, "rates_mode": "manual",
		"cdi_typed_at": "2026-03-12 12:00:00.000Z", "bcb_cdi": 13.65, "bcb_cdi_at": "2026-10-15 12:00:00.000Z"}]}`)
	r, err = notificationSettings(app)
	if err != nil || r.GetString("rates_mode") != "manual" || r.GetFloat("bcb_cdi") != 13.65 || r.GetString("cdi_typed_at")[:10] != "2026-03-12" {
		t.Errorf("got %v, %v", r, err)
	}
}

package bcb

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

var today = time.Date(2026, 10, 15, 6, 0, 0, 0, time.UTC)

func serve(t *testing.T, answer http.HandlerFunc) *Client {
	t.Helper()
	srv := httptest.NewServer(answer)
	t.Cleanup(srv.Close)
	c := NewClient()
	c.BaseURL = srv.URL
	return c
}

func TestLatest(t *testing.T) {
	var got *http.Request
	c := serve(t, func(w http.ResponseWriter, r *http.Request) {
		got = r
		// Out of order and with days still to come, as the API answers.
		_, _ = w.Write([]byte(`[{"data":"13/10/2026","valor":"12.25"},{"data":"15/10/2026","valor":"12.50"},{"data":"14/10/2026","valor":"12.25"},{"data":"20/11/2026","valor":"99"}]`))
	})
	rate, err := c.Latest(context.Background(), Selic, today)
	if err != nil || rate != (Rate{12.5, "2026-10-15"}) {
		t.Errorf("got %v, %v", rate, err)
	}
	if got.URL.Path != "/dados/serie/bcdata.sgs.432/dados" ||
		got.URL.RawQuery != "dataFinal=15%2F10%2F2026&dataInicial=25%2F09%2F2026&formato=json" {
		t.Errorf("asked for %s", got.URL)
	}
	if got.UserAgent() != "Mozilla/5.0 (compatible)" || got.Header.Get("Cookie")+got.Header.Get("Authorization")+got.Referer() != "" {
		t.Errorf("headers: %v", got.Header)
	}
}

func TestLatestRefuses(t *testing.T) {
	row := func(value string) string { return `[{"data":"14/10/2026","valor":"` + value + `"}]` }
	for name, answer := range map[string]struct {
		status int
		body   string
	}{
		"server error":  {500, row("12.25")},
		"nothing found": {404, `{"erro":{"statusCode":404}}`},
		"redirect":      {302, row("12.25")},
		"HTML":          {200, "<!DOCTYPE html><html><body>Manutenção</body></html>"},
		"empty body":    {200, ""},
		"no rows":       {200, "[]"},
		"null":          {200, "null"},
		"another shape": {200, `{"valor":"12.25"}`},
		"no value":      {200, row("")},
		"not a number":  {200, row("NaN")},
		"lost point":    {200, row("1225")},
		"a daily rate":  {200, row("0.045")},
		"negative":      {200, row("-1")},
		"bad date":      {200, `[{"data":"2026-10-14","valor":"12.25"}]`},
		"too old":       {200, `[{"data":"14/10/2020","valor":"12.25"}]`},
		"in the future": {200, `[{"data":"16/10/2026","valor":"12.25"}]`},
		"too long":      {200, row("12.25") + strings.Repeat(" ", maxBody)},
	} {
		c := serve(t, func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Location", "/elsewhere")
			w.WriteHeader(answer.status)
			_, _ = w.Write([]byte(answer.body))
		})
		if rate, err := c.Latest(context.Background(), CDI, today); err == nil {
			t.Errorf("%s: accepted as %v", name, rate)
		}
	}
}

func TestLatestTimesOut(t *testing.T) {
	calls := 0
	release := make(chan struct{})
	c := serve(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush() // the headers arrive, the body never does
		<-release
	})
	defer close(release)
	if c.HTTP.Timeout != timeout {
		t.Fatalf("timeout is %v", c.HTTP.Timeout)
	}
	c.HTTP.Timeout = 50 * time.Millisecond
	if _, err := c.Latest(context.Background(), CDI, today); err == nil || calls != 1 {
		t.Errorf("err %v after %d calls", err, calls)
	}
}

func TestIPCALimits(t *testing.T) {
	body := ""
	c := serve(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(body)) })
	body = `[{"data":"01/08/2026","valor":"-0.20"}]` // deflation, and two months behind
	if rate, err := c.Latest(context.Background(), IPCA, today); err != nil || rate != (Rate{-0.2, "2026-08-01"}) {
		t.Errorf("got %v, %v", rate, err)
	}
	body = `[{"data":"01/08/2026","valor":"463"}]`
	if rate, err := c.Latest(context.Background(), IPCA, today); err == nil {
		t.Errorf("accepted %v", rate)
	}
}

// Package bcb reads the reference rates from the public time series of Banco Central
// (SGS). Nothing but the number of a series and two dates goes in a request.
package bcb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// A variable so that a test build can point elsewhere (-ldflags -X).
var baseURL = "https://api.bcb.gov.br"

const (
	timeout = 10 * time.Second
	maxBody = 64 << 10 // the longest answer expected is 5 KB
	// Only what any client sends: no app, version or owner.
	userAgent = "Mozilla/5.0 (compatible)"
)

// Series is one of the time series, in % a year, and what is believed of it.
type Series struct {
	Code int
	// How far back the latest value may be. The IPCA of a month comes out around the
	// 10th of the next one and is dated on its 1st.
	Days     int
	Min, Max float64
}

// Names and units as registered in the SGS. The limits hold every value since 1999
// with room to spare, and refuse a daily rate or a lost decimal point.
var (
	// "Taxa de juros - CDI anualizada base 252", % a.a., business days.
	CDI = Series{Code: 4389, Days: 20, Min: 0.5, Max: 60}
	// "Taxa de juros - Meta Selic definida pelo Copom", % a.a., every day, already
	// published up to the next meeting.
	Selic = Series{Code: 432, Days: 20, Min: 0.5, Max: 60}
	// "Índice nacional de preços ao consumidor - amplo (IPCA) - em 12 meses", %, monthly.
	IPCA = Series{Code: 13522, Days: 110, Min: -5, Max: 40}
)

// Rate is a value and the day ("YYYY-MM-DD") it refers to.
type Rate struct {
	Value float64
	Date  string
}

// Client reads the series. The HTTP client and base URL are injectable for tests.
type Client struct {
	HTTP    *http.Client
	BaseURL string
}

func NewClient() *Client {
	return &Client{
		HTTP: &http.Client{
			Timeout: timeout, // the body included
			// The API does not redirect: whatever does is not it.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		BaseURL: baseURL,
	}
}

// Latest returns the value in force on a day. It asks once: whoever calls it tries
// again on another day.
func (c *Client) Latest(ctx context.Context, s Series, today time.Time) (Rate, error) {
	const day = "02/01/2006"
	from := today.AddDate(0, 0, -s.Days)
	query := url.Values{"formato": {"json"}, "dataInicial": {from.Format(day)}, "dataFinal": {today.Format(day)}}
	address := fmt.Sprintf("%s/dados/serie/bcdata.sgs.%d/dados?%s", c.BaseURL, s.Code, query.Encode())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return Rate{}, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	res, err := c.HTTP.Do(req)
	if err != nil {
		return Rate{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return Rate{}, fmt.Errorf("series %d: status %d", s.Code, res.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxBody+1))
	if err != nil {
		return Rate{}, fmt.Errorf("series %d: %w", s.Code, err)
	}
	if len(body) > maxBody {
		return Rate{}, fmt.Errorf("series %d: answer too long", s.Code)
	}
	rate, err := latest(body, from.Format(time.DateOnly), today.Format(time.DateOnly))
	if err != nil {
		return Rate{}, fmt.Errorf("series %d: %w", s.Code, err)
	}
	// Written so that NaN is refused too.
	if !(rate.Value >= s.Min && rate.Value <= s.Max) {
		return Rate{}, fmt.Errorf("series %d: %v on %s is out of the limits", s.Code, rate.Value, rate.Date)
	}
	return rate, nil
}

// latest picks the last value between two days of [{"data":"29/12/2026","valor":"13.65"}].
// The API does not promise an order, and the Selic target goes into the future.
func latest(body []byte, from, to string) (Rate, error) {
	var rows []struct{ Data, Valor string }
	if err := json.Unmarshal(body, &rows); err != nil {
		return Rate{}, err
	}
	var last Rate
	var value string
	for _, row := range rows {
		day, err := time.Parse("02/01/2006", row.Data)
		if err != nil {
			return Rate{}, err
		}
		if date := day.Format(time.DateOnly); date >= from && date <= to && date > last.Date {
			last.Date, value = date, row.Valor
		}
	}
	if last.Date == "" {
		return Rate{}, errors.New("no value for the period")
	}
	var err error
	last.Value, err = strconv.ParseFloat(value, 64)
	return last, err
}

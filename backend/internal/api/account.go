package api

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

type accountTransaction struct {
	Date        string  `json:"date"`
	Description string  `json:"description"`
	Amount      float64 `json:"amount"`
	Balance     float64 `json:"balance"`
}

// statementCollections maps the account a statement belongs to, as sent by the
// frontend, to where it is stored.
var statementCollections = map[string]string{
	"bank":    "account_transactions_invest",
	"broker":  "broker_transactions_invest",
	"company": "account_transactions", // CNPJ
}

// keptField is what was set by hand on a transaction and survives a reimport.
func keptField(collection string) string {
	if collection == "account_transactions" {
		return "link"
	}
	return "category"
}

// statementChange is what importing a statement does to what is stored.
type statementChange struct {
	Added   int            `json:"added"`
	Updated int            `json:"updated"` // stored and in the file
	Kept    []statementRow `json:"kept"`    // stored, not in the file, on a day it may have cut
	Removed []statementRow `json:"removed"` // stored, not in the file, on a day it covers
}

type statementRow struct {
	Date        string  `json:"date"`
	Description string  `json:"description"`
	Amount      float64 `json:"amount"`
	Marked      bool    `json:"marked"` // something was set on it by hand
}

// registerAccountRoutes wires the import of bank (PF and CNPJ) and broker statements.
//
//	POST /api/account/import {account, transactions} -> replaces the period they
//	cover and tells what changed
//	POST /api/account/import/preview -> the same answer, with nothing written. A route
//	of its own: a backend without it refuses the request instead of importing.
func registerAccountRoutes(app core.App, e *core.ServeEvent) {
	handler := func(preview bool) func(*core.RequestEvent) error {
		return func(re *core.RequestEvent) error { return importStatement(app, re, preview) }
	}
	e.Router.POST("/api/account/import", handler(false)).Bind(apis.RequireAuth())
	e.Router.POST("/api/account/import/preview", handler(true)).Bind(apis.RequireAuth())
}

func importStatement(app core.App, re *core.RequestEvent, preview bool) error {
	var in struct {
		Account      string               `json:"account"`
		Transactions []accountTransaction `json:"transactions"`
	}
	if err := json.NewDecoder(re.Request.Body).Decode(&in); err != nil {
		return apis.NewBadRequestError("invalid JSON body", err)
	}
	collection, ok := statementCollections[in.Account]
	if !ok {
		return apis.NewBadRequestError("account must be 'bank', 'broker' or 'company'", nil)
	}
	if len(in.Transactions) == 0 {
		return apis.NewBadRequestError("nenhum lançamento para importar", nil)
	}
	change, err := replaceStatementPeriod(app, collection, in.Transactions, preview)
	if err != nil {
		return apis.NewApiError(http.StatusUnprocessableEntity, err.Error(), nil)
	}
	return re.JSON(http.StatusOK, change)
}

// replaceStatementPeriod stores a statement (oldest transaction first) in place of
// whatever was stored between its first and last transactions, so statements that
// overlap never duplicate and what lies outside is kept. A transaction that comes back
// keeps what was set on it by hand. What is stored on the first or last date but not
// in the file stays: the file may have been cut partway through that day, or second
// where the bank gives the time. All or nothing. With `preview` nothing is written.
func replaceStatementPeriod(app core.App, collection string, in []accountTransaction, preview bool) (statementChange, error) {
	change := statementChange{Kept: []statementRow{}, Removed: []statementRow{}}
	dates := make([]types.DateTime, len(in))
	for i, t := range in {
		date, err := types.ParseDateTime(t.Date)
		if err != nil || date.IsZero() {
			return change, fmt.Errorf("lançamento %d: data inválida", i+1)
		}
		if i > 0 && date.Before(dates[i-1]) {
			return change, fmt.Errorf("lançamento %d fora de ordem", i+1)
		}
		dates[i] = date
	}
	first, last := dates[0], dates[len(dates)-1]

	mark := keptField(collection)
	err := app.RunInTransaction(func(tx core.App) error {
		var old []*core.Record
		err := tx.RecordQuery(collection).
			AndWhere(dbx.NewExp("date >= {:from} AND date <= {:to}", dbx.Params{"from": first.String(), "to": last.String()})).
			OrderBy("date", "position", "id").
			All(&old)
		if err != nil {
			return err
		}
		sameAs := matchStatement(old, in, dates, mark)

		// The stored rows to keep, by the row of the file each one goes before.
		kept := make([][]*core.Record, len(in)+1)
		marks := make([]string, len(in))
		slot := 0
		for i, r := range old {
			date := r.GetDateTime("date")
			if i == 0 || !date.Equal(old[i-1].GetDateTime("date")) {
				slot = firstSlot(old[i:], sameAs[i:], dates)
			}
			if at := sameAs[i]; at >= 0 {
				change.Updated++
				marks[at] = r.GetString(mark)
				slot = at + 1
				continue
			}
			row := statementRow{date.String(), r.GetString("description"), r.GetFloat("amount"), r.GetString(mark) != ""}
			if date.Equal(first) || date.Equal(last) {
				change.Kept = append(change.Kept, row)
				kept[slot] = append(kept[slot], r)
			} else {
				change.Removed = append(change.Removed, row)
			}
		}
		change.Added = len(in) - change.Updated
		if preview {
			return nil
		}

		stays := map[string]bool{}
		for _, records := range kept {
			for _, r := range records {
				stays[r.Id] = true
			}
		}
		for _, r := range old {
			if !stays[r.Id] {
				if err := tx.Delete(r); err != nil {
					return err
				}
			}
		}
		col, err := tx.FindCollectionByNameOrId(collection)
		if err != nil {
			return err
		}
		position := 0
		for i := 0; i <= len(in); i++ {
			for _, r := range kept[i] {
				r.Set("position", position)
				position++
				if err := tx.Save(r); err != nil {
					return err
				}
			}
			if i == len(in) {
				break
			}
			r := core.NewRecord(col)
			r.Set("date", dates[i])
			r.Set("position", position)
			position++
			r.Set("description", in[i].Description)
			r.Set("amount", in[i].Amount)
			r.Set("balance", in[i].Balance)
			r.Set(mark, marks[i])
			if err := tx.Save(r); err != nil {
				return fmt.Errorf("lançamento %d: %s", i+1, saveReason(err))
			}
		}
		return nil
	})
	return change, err
}

// matchStatement finds the row of the file each stored one came back as, -1 for none.
// First the very same row, then one of the same date, amount and balance, whose
// description the bank corrected. Equal rows are paired in order, and where the file
// has fewer of them, those with something set by hand go first.
func matchStatement(old []*core.Record, in []accountTransaction, dates []types.DateTime, mark string) []int {
	sameAs := make([]int, len(old))
	for i := range sameAs {
		sameAs[i] = -1
	}
	taken := make([]bool, len(in))
	for _, described := range []bool{true, false} {
		key := func(date types.DateTime, description string, amount, balance float64) string {
			if !described {
				description = ""
			}
			return fmt.Sprintf("%s|%s|%.2f|%.2f", date, description, amount, balance)
		}
		inFile := map[string]int{}
		for i, t := range in {
			if !taken[i] {
				inFile[key(dates[i], t.Description, t.Amount, t.Balance)]++
			}
		}
		stored := map[string][]int{}
		for i, r := range old {
			if sameAs[i] < 0 {
				k := key(r.GetDateTime("date"), r.GetString("description"), r.GetFloat("amount"), r.GetFloat("balance"))
				stored[k] = append(stored[k], i)
			}
		}
		for k, rows := range stored {
			extra := len(rows) - inFile[k]
			if extra <= 0 {
				continue
			}
			var chosen []int
			for _, i := range rows {
				if extra > 0 && old[i].GetString(mark) == "" {
					extra--
					continue
				}
				chosen = append(chosen, i)
			}
			stored[k] = chosen
		}
		for i, t := range in {
			if taken[i] {
				continue
			}
			k := key(dates[i], t.Description, t.Amount, t.Balance)
			if rows := stored[k]; len(rows) > 0 {
				sameAs[rows[0]] = i
				stored[k] = rows[1:]
				taken[i] = true
			}
		}
	}
	return sameAs
}

// firstSlot is where the rows of a date go until one of them is found in the file:
// before the file's rows of that date or, when it has none of the stored ones, after
// them, unless the date is the first of a longer file, which then began later in it.
func firstSlot(old []*core.Record, sameAs []int, dates []types.DateTime) int {
	date := old[0].GetDateTime("date")
	from := 0
	for from < len(dates) && dates[from].Before(date) {
		from++
	}
	for i, r := range old {
		if !r.GetDateTime("date").Equal(date) {
			break
		}
		if sameAs[i] >= 0 {
			return from
		}
	}
	if date.Equal(dates[0]) && !date.Equal(dates[len(dates)-1]) {
		return from
	}
	for from < len(dates) && dates[from].Equal(date) {
		from++
	}
	return from
}

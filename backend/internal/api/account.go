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

// registerAccountRoutes wires the import of bank (PF and CNPJ) and broker statements.
//
//	POST /api/account/import {account, transactions} -> replaces the period they cover
func registerAccountRoutes(app core.App, e *core.ServeEvent) {
	e.Router.POST("/api/account/import", func(re *core.RequestEvent) error {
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
			return apis.NewBadRequestError("no transactions to import", nil)
		}
		if err := replaceStatementPeriod(app, collection, in.Transactions); err != nil {
			return apis.NewApiError(http.StatusUnprocessableEntity, "import failed: "+err.Error(), err)
		}
		return re.JSON(http.StatusOK, map[string]any{"imported": len(in.Transactions)})
	}).Bind(apis.RequireAuth())
}

// replaceStatementPeriod stores a statement (oldest transaction first) in place of
// whatever was stored between its first and last transactions, so statements that
// overlap never duplicate and what lies outside is kept. A transaction that
// comes back keeps what was set on it by hand. All or nothing.
func replaceStatementPeriod(app core.App, collection string, in []accountTransaction) error {
	dates := make([]types.DateTime, len(in))
	for i, t := range in {
		date, err := types.ParseDateTime(t.Date)
		if err != nil || date.IsZero() {
			return fmt.Errorf("transaction %d has an invalid date", i+1)
		}
		if i > 0 && date.Before(dates[i-1]) {
			return fmt.Errorf("transaction %d is out of order", i+1)
		}
		dates[i] = date
	}
	key := func(date types.DateTime, description string, amount, balance float64) string {
		return fmt.Sprintf("%s|%s|%.2f|%.2f", date, description, amount, balance)
	}

	kept := keptField(collection)
	return app.RunInTransaction(func(tx core.App) error {
		old, err := tx.FindAllRecords(collection, dbx.NewExp(
			"date >= {:from} AND date <= {:to}",
			dbx.Params{"from": dates[0].String(), "to": dates[len(dates)-1].String()},
		))
		if err != nil {
			return err
		}
		byHand := map[string]string{}
		for _, r := range old {
			if v := r.GetString(kept); v != "" {
				byHand[key(r.GetDateTime("date"), r.GetString("description"), r.GetFloat("amount"), r.GetFloat("balance"))] = v
			}
			if err := tx.Delete(r); err != nil {
				return err
			}
		}

		col, err := tx.FindCollectionByNameOrId(collection)
		if err != nil {
			return err
		}
		for i, t := range in {
			r := core.NewRecord(col)
			r.Set("date", dates[i])
			r.Set("position", i)
			r.Set("description", t.Description)
			r.Set("amount", t.Amount)
			r.Set("balance", t.Balance)
			if v := byHand[key(dates[i], t.Description, t.Amount, t.Balance)]; v != "" {
				r.Set(kept, v)
			}
			if err := tx.Save(r); err != nil {
				return err
			}
		}
		return nil
	})
}

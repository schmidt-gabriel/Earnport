package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type cardTransaction struct {
	Date         string  `json:"date"`
	Merchant     string  `json:"merchant"`
	Holder       string  `json:"holder"`
	Amount       float64 `json:"amount"`
	Installment  int     `json:"installment"`
	Installments int     `json:"installments"`
	Category     string  `json:"category"`
}

type cardImport struct {
	Month        string            `json:"month"`
	Transactions []cardTransaction `json:"transactions"`
}

// registerCardRoutes wires the credit card invoice import.
//
//	POST /api/card/import {month, transactions} -> replaces that month's invoice
func registerCardRoutes(app core.App, e *core.ServeEvent) {
	e.Router.POST("/api/card/import", func(re *core.RequestEvent) error {
		var in cardImport
		if err := json.NewDecoder(re.Request.Body).Decode(&in); err != nil {
			return apis.NewBadRequestError("invalid JSON body", err)
		}
		if len(in.Transactions) == 0 {
			return apis.NewBadRequestError("nenhuma compra para importar", nil)
		}
		id, err := replaceCardInvoice(app, in)
		if err != nil {
			return apis.NewApiError(http.StatusUnprocessableEntity, err.Error(), nil)
		}
		return re.JSON(http.StatusOK, map[string]any{"invoice": id, "imported": len(in.Transactions)})
	}).Bind(apis.RequireAuth())
}

// replaceCardInvoice stores a month's invoice, dropping the transactions of a
// previous import of the same month. All or nothing: a bad row keeps what was
// there before.
func replaceCardInvoice(app core.App, in cardImport) (string, error) {
	var id string
	err := app.RunInTransaction(func(tx core.App) error {
		invoice, err := tx.FindFirstRecordByData("card_invoices_invest", "month", in.Month)
		if errors.Is(err, sql.ErrNoRows) {
			col, err := tx.FindCollectionByNameOrId("card_invoices_invest")
			if err != nil {
				return err
			}
			invoice = core.NewRecord(col)
			invoice.Set("month", in.Month)
		} else if err != nil {
			return err
		}
		if err := tx.Save(invoice); err != nil {
			return errors.New(saveReason(err))
		}
		id = invoice.Id

		old, err := tx.FindAllRecords("card_transactions_invest", dbx.HashExp{"invoice": id})
		if err != nil {
			return err
		}
		for _, r := range old {
			if err := tx.Delete(r); err != nil {
				return err
			}
		}

		col, err := tx.FindCollectionByNameOrId("card_transactions_invest")
		if err != nil {
			return err
		}
		for i, t := range in.Transactions {
			r := core.NewRecord(col)
			r.Set("invoice", id)
			r.Set("date", t.Date)
			r.Set("merchant", t.Merchant)
			r.Set("holder", t.Holder)
			r.Set("amount", t.Amount)
			r.Set("installment", t.Installment)
			r.Set("installments", t.Installments)
			r.Set("category", t.Category)
			if err := tx.Save(r); err != nil {
				return fmt.Errorf("compra %d: %s", i+1, saveReason(err))
			}
		}
		return nil
	})
	return id, err
}

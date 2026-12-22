package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Statement of the company's bank account (CNPJ). What each transaction relates
// to is worked out on display; `link` is only set when it was chosen by hand.
func init() {
	m.Register(func(app core.App) error {
		rule := authRule()
		col := core.NewBaseCollection("account_transactions")
		col.ListRule, col.ViewRule, col.CreateRule, col.UpdateRule, col.DeleteRule = rule, rule, rule, rule, rule
		col.Fields.Add(
			// The bank gives the day only.
			&core.DateField{Name: "date", Required: true},
			// Order within the imported file.
			&core.NumberField{Name: "position", OnlyInt: true, Min: ptr(0.0)},
			&core.TextField{Name: "description", Required: true, Presentable: true, Max: 300},
			// Negative when money leaves the account.
			&core.NumberField{Name: "amount"},
			// "collection:id" (or "tax_periods:id:irpj|csll"), "none" for nothing to
			// relate, empty for automatic.
			&core.TextField{Name: "link", Max: 100},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		col.AddIndex("idx_account_transactions_date", false, "date", "")
		return app.Save(col)
	}, func(app core.App) error {
		col, err := app.FindCollectionByNameOrId("account_transactions")
		if err != nil {
			return err
		}
		return app.Delete(col)
	})
}

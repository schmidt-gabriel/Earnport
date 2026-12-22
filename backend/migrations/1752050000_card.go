package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Credit card invoices (Pessoa Física), imported from the bank's CSV: one
// invoice per month and its transactions. A transaction stores a category only
// when it was corrected on its own; otherwise it follows the merchant's rule
// (card_rules_invest) or the inference in the frontend.
func init() {
	m.Register(func(app core.App) error {
		rule := authRule()

		invoices := core.NewBaseCollection("card_invoices_invest")
		invoices.ListRule, invoices.ViewRule, invoices.CreateRule, invoices.UpdateRule, invoices.DeleteRule = rule, rule, rule, rule, rule
		invoices.Fields.Add(
			&core.TextField{Name: "month", Required: true, Presentable: true, Pattern: `^\d{4}-(0[1-9]|1[0-2])$`},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		invoices.AddIndex("idx_card_invoices_invest_month", true, "month", "")
		if err := app.Save(invoices); err != nil {
			return err
		}

		transactions := core.NewBaseCollection("card_transactions_invest")
		transactions.ListRule, transactions.ViewRule, transactions.CreateRule, transactions.UpdateRule, transactions.DeleteRule = rule, rule, rule, rule, rule
		transactions.Fields.Add(
			&core.RelationField{Name: "invoice", Required: true, CollectionId: invoices.Id, MaxSelect: 1, CascadeDelete: true},
			&core.DateField{Name: "date", Required: true},
			&core.TextField{Name: "merchant", Required: true, Presentable: true, Max: 200},
			&core.TextField{Name: "holder", Max: 100},
			// Negative for a refund.
			&core.NumberField{Name: "amount"},
			// "3 de 6" -> 3 and 6; both 0 when paid in full.
			&core.NumberField{Name: "installment", OnlyInt: true, Min: ptr(0.0)},
			&core.NumberField{Name: "installments", OnlyInt: true, Min: ptr(0.0)},
			&core.TextField{Name: "category", Max: 60},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		transactions.AddIndex("idx_card_transactions_invest_invoice", false, "invoice", "")
		if err := app.Save(transactions); err != nil {
			return err
		}

		rules := core.NewBaseCollection("card_rules_invest")
		rules.ListRule, rules.ViewRule, rules.CreateRule, rules.UpdateRule, rules.DeleteRule = rule, rule, rule, rule, rule
		rules.Fields.Add(
			// Normalized merchant name (merchantKey in frontend/src/lib/card.ts).
			&core.TextField{Name: "merchant", Required: true, Presentable: true, Max: 200},
			&core.TextField{Name: "category", Required: true, Max: 60},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		rules.AddIndex("idx_card_rules_invest_merchant", true, "merchant", "")
		return app.Save(rules)
	}, func(app core.App) error {
		for _, name := range []string{"card_rules_invest", "card_transactions_invest", "card_invoices_invest"} {
			col, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			if err := app.Delete(col); err != nil {
				return err
			}
		}
		return nil
	})
}

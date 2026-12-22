package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Statements of the bank account (CSV) and of the investment account at the
// broker (XLSX), both Pessoa Física, plus the balance typed in by hand to compare with it. As with the card, a
// transaction stores a category only when it was corrected on its own.
func init() {
	m.Register(func(app core.App) error {
		rule := authRule()

		transactions := core.NewBaseCollection("account_transactions_invest")
		transactions.ListRule, transactions.ViewRule, transactions.CreateRule, transactions.UpdateRule, transactions.DeleteRule = rule, rule, rule, rule, rule
		transactions.Fields.Add(
			// The bank's own wall-clock time, stored as if it were UTC.
			&core.DateField{Name: "date", Required: true},
			// Order within the imported file: rows may share the same second.
			&core.NumberField{Name: "position", OnlyInt: true, Min: ptr(0.0)},
			&core.TextField{Name: "description", Required: true, Presentable: true, Max: 300},
			// Negative when money leaves the account.
			&core.NumberField{Name: "amount"},
			// Account balance right after this transaction.
			&core.NumberField{Name: "balance"},
			&core.TextField{Name: "category", Max: 60},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		transactions.AddIndex("idx_account_transactions_invest_date", false, "date", "")
		if err := app.Save(transactions); err != nil {
			return err
		}

		rules := core.NewBaseCollection("account_rules_invest")
		rules.ListRule, rules.ViewRule, rules.CreateRule, rules.UpdateRule, rules.DeleteRule = rule, rule, rule, rule, rule
		rules.Fields.Add(
			// Direction and normalized name (partyKey in frontend/src/lib/account.ts).
			&core.TextField{Name: "party", Required: true, Presentable: true, Max: 300},
			&core.TextField{Name: "category", Required: true, Max: 60},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		rules.AddIndex("idx_account_rules_invest_party", true, "party", "")
		if err := app.Save(rules); err != nil {
			return err
		}

		// Same shape without a category: the kind comes from the description.
		broker := core.NewBaseCollection("broker_transactions_invest")
		broker.ListRule, broker.ViewRule, broker.CreateRule, broker.UpdateRule, broker.DeleteRule = rule, rule, rule, rule, rule
		broker.Fields.Add(
			// Settlement day, the one the balance follows.
			&core.DateField{Name: "date", Required: true},
			&core.NumberField{Name: "position", OnlyInt: true, Min: ptr(0.0)},
			&core.TextField{Name: "description", Required: true, Presentable: true, Max: 300},
			&core.NumberField{Name: "amount"},
			&core.NumberField{Name: "balance"},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		broker.AddIndex("idx_broker_transactions_invest_date", false, "date", "")
		if err := app.Save(broker); err != nil {
			return err
		}

		// An empty date means no balance was typed in: 0 is a real balance.
		if err := addField(app, "settings_invest", &core.NumberField{Name: "account_balance"}); err != nil {
			return err
		}
		return addField(app, "settings_invest", &core.DateField{Name: "account_balance_at"})
	}, func(app core.App) error {
		for _, f := range []string{"account_balance_at", "account_balance"} {
			if err := dropField(app, "settings_invest", f); err != nil {
				return err
			}
		}
		for _, name := range []string{"broker_transactions_invest", "account_rules_invest", "account_transactions_invest"} {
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

package migrations

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// The spending category "Reforma" of Pessoa Física is now "Obra/Reforma". Its name is
// stored on what was corrected by hand, in the rules and in the key of the forecast's rule.
// The expenses of the company have categories of their own and stay.
//
// In SQL and not by saving each record: `updated` tells which rule of the forecast was
// saved last. Only the exact name changes. Down gives the old name to every "Obra/Reforma".
func init() {
	m.Register(func(app core.App) error {
		return renameCategory(app, "Reforma", "Obra/Reforma")
	}, func(app core.App) error {
		return renameCategory(app, "Obra/Reforma", "Reforma")
	})
}

func renameCategory(app core.App, from, to string) error {
	for _, collection := range []string{
		"card_transactions_invest", "card_rules_invest", "account_transactions_invest", "account_rules_invest",
	} {
		if _, err := app.DB().Update(collection, dbx.Params{"category": to}, dbx.HashExp{"category": from}).Execute(); err != nil {
			return err
		}
	}
	// The key is unique: a rule already under the new name wins, and the old one is left unused.
	_, err := app.DB().NewQuery(`
		UPDATE {{recurring_rules_invest}} SET [[key]] = {:to}
		WHERE [[key]] = {:from} AND NOT EXISTS (SELECT 1 FROM {{recurring_rules_invest}} WHERE [[key]] = {:to})
	`).Bind(dbx.Params{"from": "category:" + from, "to": "category:" + to}).Execute()
	return err
}

package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Drops the account balance typed in by hand and its date: the balance is always
// the statement's. The down migration brings both fields back, empty.
func init() {
	m.Register(func(app core.App) error {
		for _, f := range []string{"account_balance_at", "account_balance"} {
			if err := dropField(app, "settings_invest", f); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		if err := addField(app, "settings_invest", &core.NumberField{Name: "account_balance"}); err != nil {
			return err
		}
		return addField(app, "settings_invest", &core.DateField{Name: "account_balance_at"})
	})
}

package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// The title or fund a line of the broker's statement is of, chosen by hand: its id,
// "none" for a line of neither, empty while nobody said. Text and not a relation, as in
// account_transactions: an asset that was deleted leaves the line without an answer.
//
// And, on a title, that its redemption was credited in another account, so nobody looks for it.
func init() {
	m.Register(func(app core.App) error {
		if err := addField(app, "broker_transactions_invest", &core.TextField{Name: "link", Max: 100}); err != nil {
			return err
		}
		return addField(app, "investments_invest", &core.BoolField{Name: "credit_elsewhere"})
	}, func(app core.App) error {
		if err := dropField(app, "investments_invest", "credit_elsewhere"); err != nil {
			return err
		}
		return dropField(app, "broker_transactions_invest", "link")
	})
}

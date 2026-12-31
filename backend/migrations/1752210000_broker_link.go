package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// The title a line of the broker's statement redeems or taxes, chosen by hand: its id,
// "none" for a line of no title, empty while nobody said. Text and not a relation, as in
// account_transactions: a title that was deleted leaves the line without an answer.
func init() {
	m.Register(func(app core.App) error {
		return addField(app, "broker_transactions_invest", &core.TextField{Name: "link", Max: 100})
	}, func(app core.App) error {
		return dropField(app, "broker_transactions_invest", "link")
	})
}

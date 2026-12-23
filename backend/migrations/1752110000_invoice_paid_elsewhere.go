package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Marks a card invoice that was not paid from the account whose statement is
// imported, so the Conta page stops looking for its payment there.
func init() {
	m.Register(func(app core.App) error {
		return addField(app, "card_invoices_invest", &core.BoolField{Name: "paid_elsewhere"})
	}, func(app core.App) error {
		return dropField(app, "card_invoices_invest", "paid_elsewhere")
	})
}

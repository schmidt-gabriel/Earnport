package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Marks an expense that was not paid from the company's account, so the CNPJ
// Conta page stops looking for its payment in the statement.
func init() {
	m.Register(func(app core.App) error {
		return addField(app, "expenses", &core.BoolField{Name: "paid_elsewhere"})
	}, func(app core.App) error {
		return dropField(app, "expenses", "paid_elsewhere")
	})
}

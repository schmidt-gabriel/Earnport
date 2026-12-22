package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Marks a distribution that went to a bank account other than the one whose
// statement is imported, so the Conta page stops expecting it there. It has no
// effect on taxes.
func init() {
	m.Register(func(app core.App) error {
		return addField(app, "profit_distributions", &core.BoolField{Name: "other_account"})
	}, func(app core.App) error {
		return dropField(app, "profit_distributions", "other_account")
	})
}

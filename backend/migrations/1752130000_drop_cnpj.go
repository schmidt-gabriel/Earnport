package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Drops the company's CNPJ number: no screen shows or edits it. The down
// migration brings the field back, empty.
func init() {
	m.Register(func(app core.App) error {
		return dropField(app, "settings", "cnpj")
	}, func(app core.App) error {
		return addField(app, "settings", &core.TextField{Name: "cnpj", Max: 20})
	})
}

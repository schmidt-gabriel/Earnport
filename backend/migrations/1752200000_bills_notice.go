package migrations

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Whether the company bills about to fall due are announced on the webhook. Empty counts
// as on, so a record created without it, as by a backup from before it, keeps the notice.
func init() {
	m.Register(func(app core.App) error {
		field := &core.SelectField{Name: "bills_notice", MaxSelect: 1, Values: []string{"on", "off"}}
		if err := addField(app, "settings_invest", field); err != nil {
			return err
		}
		// Straight to the table: `updated` stays.
		_, err := app.DB().Update("settings_invest", dbx.Params{"bills_notice": "on"}, nil).Execute()
		return err
	}, func(app core.App) error {
		return dropField(app, "settings_invest", "bills_notice")
	})
}

package migrations

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// The weekly notice of what is pending: whether it goes out, of which sides, and the
// address of the app its link leads to. Empty counts as on and as both sides, so a
// record created without the fields, as by a backup from before them, keeps the notice.
func init() {
	m.Register(func(app core.App) error {
		for _, f := range []core.Field{
			&core.SelectField{Name: "pending_notice", MaxSelect: 1, Values: []string{"on", "off"}},
			&core.SelectField{Name: "pending_notice_side", MaxSelect: 1, Values: []string{"both", "pj", "pf"}},
			// An origin: "https://earnport.example.com", with nothing after the host.
			&core.TextField{Name: "app_url", Max: 300, Pattern: `^https?://[^\s/?#]+$`},
		} {
			if err := addField(app, "settings_invest", f); err != nil {
				return err
			}
		}
		// Straight to the table: `updated` stays.
		_, err := app.DB().Update("settings_invest", dbx.Params{"pending_notice": "on", "pending_notice_side": "both"}, nil).Execute()
		return err
	}, func(app core.App) error {
		for _, f := range []string{"app_url", "pending_notice_side", "pending_notice"} {
			if err := dropField(app, "settings_invest", f); err != nil {
				return err
			}
		}
		return nil
	})
}

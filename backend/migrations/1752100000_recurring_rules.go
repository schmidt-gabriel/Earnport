package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// What the owner said repeats every month, or does not, for the Pessoa Física
// forecast, plus the days the card closes and is due, which tell when an invoice
// should already be imported.
func init() {
	m.Register(func(app core.App) error {
		rule := authRule()
		col := core.NewBaseCollection("recurring_rules_invest")
		col.ListRule, col.ViewRule, col.CreateRule, col.UpdateRule, col.DeleteRule = rule, rule, rule, rule, rule
		col.Fields.Add(
			// "category:NAME" or "name:KEY" (categoryRule and nameRule in
			// frontend/src/lib/forecast.ts).
			&core.TextField{Name: "key", Required: true, Presentable: true, Max: 320},
			&core.SelectField{Name: "mark", Required: true, MaxSelect: 1, Values: []string{"repeat", "once"}},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		col.AddIndex("idx_recurring_rules_invest_key", true, "key", "")
		if err := app.Save(col); err != nil {
			return err
		}
		// 0 means "not set".
		for _, name := range []string{"card_closing_day", "card_due_day"} {
			field := &core.NumberField{Name: name, OnlyInt: true, Min: ptr(0.0), Max: ptr(31.0)}
			if err := addField(app, "settings_invest", field); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, f := range []string{"card_due_day", "card_closing_day"} {
			if err := dropField(app, "settings_invest", f); err != nil {
				return err
			}
		}
		col, err := app.FindCollectionByNameOrId("recurring_rules_invest")
		if err != nil {
			return err
		}
		return app.Delete(col)
	})
}

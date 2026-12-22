package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// What everything with a given name on the company's statement is, when no record
// explains it: nothing to relate, or a personal expense.
func init() {
	m.Register(func(app core.App) error {
		rule := authRule()
		col := core.NewBaseCollection("account_rules")
		col.ListRule, col.ViewRule, col.CreateRule, col.UpdateRule, col.DeleteRule = rule, rule, rule, rule, rule
		col.Fields.Add(
			// Direction and normalized name (companyKey in frontend/src/lib/companyAccount.ts).
			&core.TextField{Name: "party", Required: true, Presentable: true, Max: 300},
			&core.SelectField{Name: "mark", Required: true, MaxSelect: 1, Values: []string{"none", "personal"}},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		col.AddIndex("idx_account_rules_party", true, "party", "")
		return app.Save(col)
	}, func(app core.App) error {
		col, err := app.FindCollectionByNameOrId("account_rules")
		if err != nil {
			return err
		}
		return app.Delete(col)
	})
}

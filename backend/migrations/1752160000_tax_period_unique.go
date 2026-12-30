package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

const taxPeriodIndex = "idx_tax_periods_year_quarter"

// One snapshot per quarter. Two requests at once could store it twice: of those the
// one updated last stays, as it is the one that was reopened or locked by hand, if any
// was. The down migration drops the index and does not bring the others back.
func init() {
	m.Register(func(app core.App) error {
		_, err := app.DB().NewQuery(`
			DELETE FROM {{tax_periods}} WHERE [[id]] IN (
				SELECT [[id]] FROM (
					SELECT [[id]], ROW_NUMBER() OVER (
						PARTITION BY [[year]], [[quarter]] ORDER BY [[updated]] DESC, [[created]], [[rowid]]
					) AS [[nth]] FROM {{tax_periods}}
				) WHERE [[nth]] > 1
			)`).Execute()
		if err != nil {
			return err
		}
		periods, err := app.FindCollectionByNameOrId("tax_periods")
		if err != nil {
			return err
		}
		periods.AddIndex(taxPeriodIndex, true, "`year`, `quarter`", "")
		return app.Save(periods)
	}, func(app core.App) error {
		periods, err := app.FindCollectionByNameOrId("tax_periods")
		if err != nil {
			return err
		}
		periods.RemoveIndex(taxPeriodIndex)
		return app.Save(periods)
	})
}

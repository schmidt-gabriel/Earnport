package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Turns on PocketBase's batch endpoint, off by default: several records saved in one
// transaction, which Distribuição de Lucros needs to keep the IRRF of a month whole.
func init() {
	set := func(enabled bool) func(app core.App) error {
		return func(app core.App) error {
			settings := app.Settings()
			settings.Batch.Enabled = enabled
			return app.Save(settings)
		}
	}
	m.Register(set(true), set(false))
}

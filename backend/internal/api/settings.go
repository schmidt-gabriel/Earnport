package api

import "github.com/pocketbase/pocketbase/core"

// settingsDefaults is what each singleton starts with. The tax parameters match the
// README table (validated against the real DARFs).
var settingsDefaults = map[string]map[string]any{
	"settings": {
		"irpj_presumption_reduced":  0.16,
		"irpj_presumption_standard": 0.32,
		"irpj_reduced_annual_limit": 120000.0,
		"irpj_rate":                 0.15,
		"irpj_adicional_rate":       0.10,
		"irpj_adicional_threshold":  60000.0,
		"csll_presumption":          0.32,
		"csll_rate":                 0.09,
	},
	"settings_invest": {
		"cdi_rate": 13.90, // % a.a.
	},
}

// EnsureSettings creates the settings record of each side when there is none, on a
// fresh database or after a backup without it: /api/tax/* answers 404 without one.
// It never touches an existing record.
func EnsureSettings(app core.App) error {
	for name, defaults := range settingsDefaults {
		total, err := app.CountRecords(name)
		if err != nil {
			return err
		}
		if total > 0 {
			continue
		}
		col, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			return err
		}
		rec := core.NewRecord(col)
		rec.Load(defaults)
		if err := app.Save(rec); err != nil {
			return err
		}
		app.Logger().Info("settings created with the defaults", "collection", name)
	}
	return nil
}

// keepOtherSettings makes a form write only what it changed. The records API writes the
// whole record as it read it, which would undo what another form, or the rates of Banco
// Central, stored in between.
func keepOtherSettings(app core.App) {
	app.OnRecordUpdateRequest("settings_invest").BindFunc(func(e *core.RecordRequestEvent) error {
		e.Record.IgnoreUnchangedFields(true)
		return e.Next()
	})
}

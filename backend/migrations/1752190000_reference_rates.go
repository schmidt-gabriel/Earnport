package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

var referenceRateFields = func() []core.Field {
	fields := []core.Field{
		// Empty counts as auto, so a record from before the field, as in a backup, updates itself.
		&core.SelectField{Name: "rates_mode", MaxSelect: 1, Values: []string{"auto", "manual"}},
		// Since when Banco Central is tried for a rate it never gave.
		&core.DateField{Name: "bcb_waiting_since"},
	}
	for _, rate := range []string{"cdi", "ipca", "selic"} {
		fields = append(fields,
			// The day the owner typed `<rate>_rate`; empty when not known.
			&core.DateField{Name: rate + "_typed_at"},
			// What Banco Central gave: the value, the day it refers to and the day it was
			// last read. Without the last, there is none.
			&core.NumberField{Name: "bcb_" + rate},
			&core.DateField{Name: "bcb_" + rate + "_date"},
			&core.DateField{Name: "bcb_" + rate + "_at"},
		)
	}
	return fields
}

// The reference rates read from Banco Central, beside the typed ones, which stay as
// they are. Those get no date here: nothing tells when they were typed.
func init() {
	m.Register(func(app core.App) error {
		for _, f := range referenceRateFields() {
			if err := addField(app, "settings_invest", f); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, f := range referenceRateFields() {
			if err := dropField(app, "settings_invest", f.GetName()); err != nil {
				return err
			}
		}
		return nil
	})
}

package api

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

// platformRefs lists every field that stores a platform by name. Platforms are
// referenced as free text (not a relation), so a rename has to be carried over
// to them or old records keep showing the previous name.
var platformRefs = []struct{ collection, field string }{
	{"remittances", "platform"},
	{"imports", "platform"},
	{"clients", "default_platform"},
}

// bindPlatformRename renames the platform in every record that references it
// whenever a platform's name changes, in the same transaction as the rename.
func bindPlatformRename(app core.App) {
	app.OnRecordUpdate("platforms").BindFunc(func(e *core.RecordEvent) error {
		// Read the stored name rather than e.Record.Original(): the original
		// snapshot is not guaranteed to hold the persisted value.
		stored, err := e.App.FindRecordById("platforms", e.Record.Id)
		if err != nil {
			return err
		}
		oldName := stored.GetString("name")
		newName := e.Record.GetString("name")
		if oldName == "" || oldName == newName {
			return e.Next()
		}
		return e.App.RunInTransaction(func(tx core.App) error {
			e.App = tx
			if err := e.Next(); err != nil {
				return err
			}
			return renamePlatformRefs(tx, oldName, newName)
		})
	})
}

func renamePlatformRefs(app core.App, oldName, newName string) error {
	for _, ref := range platformRefs {
		records, err := app.FindAllRecords(ref.collection, dbx.HashExp{ref.field: oldName})
		if err != nil {
			return err
		}
		for _, r := range records {
			r.Set(ref.field, newName)
			if err := app.Save(r); err != nil {
				return err
			}
		}
	}
	return nil
}

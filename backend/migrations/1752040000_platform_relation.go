package migrations

import (
	"strings"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Turns remittances.platform, imports.platform and clients.default_platform
// from free text into relations to `platforms`. As text, every record carried
// its own copy of the name, so renaming a platform in Config left the records
// on the old name (and a record could name a platform that no longer exists).
//
// PocketBase forbids changing a field's type in place, so each field is
// dropped and re-added under the same name, snapshotting the values first and
// writing them back converted: up maps a name to the platform's id, creating
// an inactive platform for any name missing from the list so no record loses
// its value; down maps the id back to the name.

// platformRefFields are the fields that point at a platform.
var platformRefFields = []struct {
	collection, field string
	required          bool
}{
	{"remittances", "platform", true},
	{"imports", "platform", true},
	{"clients", "default_platform", false},
}

func init() {
	m.Register(func(app core.App) error {
		platforms, err := app.FindCollectionByNameOrId("platforms")
		if err != nil {
			return err
		}
		idByName, err := platformIdsByName(app)
		if err != nil {
			return err
		}
		toId := func(name string) (string, error) {
			name = strings.TrimSpace(name)
			if name == "" {
				return "", nil
			}
			if id, ok := idByName[name]; ok {
				return id, nil
			}
			p := core.NewRecord(platforms)
			p.Set("name", name)
			p.Set("active", false)
			if err := app.Save(p); err != nil {
				return "", err
			}
			idByName[name] = p.Id
			return p.Id, nil
		}
		for _, ref := range platformRefFields {
			field := &core.RelationField{
				Name:         ref.field,
				Required:     ref.required,
				CollectionId: platforms.Id,
				MaxSelect:    1,
			}
			if err := swapPlatformField(app, ref.collection, field, toId); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		nameById := map[string]string{}
		records, err := app.FindAllRecords("platforms")
		if err != nil {
			return err
		}
		for _, p := range records {
			nameById[p.Id] = p.GetString("name")
		}
		toName := func(id string) (string, error) { return nameById[id], nil }
		for _, ref := range platformRefFields {
			field := &core.TextField{Name: ref.field, Required: ref.required, Max: 100}
			if err := swapPlatformField(app, ref.collection, field, toName); err != nil {
				return err
			}
		}
		return nil
	})
}

// platformIdsByName maps each platform name to its id. Names are not unique in
// the schema; the first record wins, which is fine for a hand-kept list.
func platformIdsByName(app core.App) (map[string]string, error) {
	records, err := app.FindAllRecords("platforms")
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(records))
	for _, p := range records {
		name := strings.TrimSpace(p.GetString("name"))
		if _, seen := out[name]; !seen {
			out[name] = p.Id
		}
	}
	return out, nil
}

// swapPlatformField replaces collection.<field.Name> with `field`, writing
// every record's previous value back through `conv`.
func swapPlatformField(app core.App, collection string, field core.Field, conv func(string) (string, error)) error {
	col, err := app.FindCollectionByNameOrId(collection)
	if err != nil {
		return err
	}
	name := field.GetName()
	records, err := app.FindAllRecords(collection)
	if err != nil {
		return err
	}
	saved := make(map[string]string, len(records))
	for _, r := range records {
		v, err := conv(r.GetString(name))
		if err != nil {
			return err
		}
		saved[r.Id] = v
	}

	col.Fields.RemoveByName(name)
	col.Fields.Add(field)
	if err := app.Save(col); err != nil {
		return err
	}

	records, err = app.FindAllRecords(collection)
	if err != nil {
		return err
	}
	for _, r := range records {
		r.Set(name, saved[r.Id])
		if err := app.Save(r); err != nil {
			return err
		}
	}
	return nil
}

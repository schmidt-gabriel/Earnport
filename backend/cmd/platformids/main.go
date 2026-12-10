// Command platformids converts a backup made while platforms were free text
// into the current format, where remittances.platform, imports.platform and
// clients.default_platform hold the id of a `platforms` record.
//
//	cd backend && go run ./cmd/platformids < old.json > new.json
//
// Each name is matched to the platform of the same name in the backup. A name
// missing from the list gets a new inactive platform, reported on stderr, so
// no record loses its value. Values that already are platform ids are kept, so
// running it twice is harmless.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/pocketbase/pocketbase/tools/security"
)

// refs lists the fields that point at a platform.
var refs = []struct{ collection, field string }{
	{"remittances", "platform"},
	{"imports", "platform"},
	{"clients", "default_platform"},
}

type dump map[string][]map[string]any

func main() {
	created, err := run(os.Stdin, os.Stdout)
	if err != nil {
		fmt.Fprintln(os.Stderr, "platformids:", err)
		os.Exit(1)
	}
	for _, name := range created {
		fmt.Fprintf(os.Stderr, "created inactive platform %q\n", name)
	}
}

func run(in io.Reader, out io.Writer) ([]string, error) {
	dec := json.NewDecoder(in)
	dec.UseNumber() // keep amounts exactly as written
	var d dump
	if err := dec.Decode(&d); err != nil {
		return nil, fmt.Errorf("reading backup: %w", err)
	}
	created := convert(d, func() string { return security.RandomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789") })
	enc := json.NewEncoder(out)
	enc.SetIndent("", "  ")
	if err := enc.Encode(d); err != nil {
		return nil, err
	}
	return created, nil
}

// convert rewrites the platform names in d into ids, adding a platform for any
// unknown name, and returns the names of the platforms it added.
func convert(d dump, newId func() string) []string {
	ids := map[string]bool{}
	idByName := map[string]string{}
	for _, p := range d["platforms"] {
		id, _ := p["id"].(string)
		name, _ := p["name"].(string)
		name = strings.TrimSpace(name)
		ids[id] = true
		if _, seen := idByName[name]; !seen {
			idByName[name] = id
		}
	}

	var created []string
	for _, ref := range refs {
		for _, r := range d[ref.collection] {
			v, _ := r[ref.field].(string)
			v = strings.TrimSpace(v)
			if v == "" || ids[v] {
				continue
			}
			id, ok := idByName[v]
			if !ok {
				id = newId()
				d["platforms"] = append(d["platforms"], map[string]any{"id": id, "name": v, "active": false})
				ids[id] = true
				idByName[v] = id
				created = append(created, v)
			}
			r[ref.field] = id
		}
	}
	return created
}

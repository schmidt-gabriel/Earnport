package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

// registerImportRoutes wires the way back of /api/export/backup.
//
//	POST /api/import/backup?mode=preview   -> what the file holds against what is
//	stored, and what appending it would add
//	POST /api/import/backup?mode=overwrite -> replaces everything
//	POST /api/import/backup?mode=append    -> adds what is not stored yet
//
// Both make a copy of the database first.
func registerImportRoutes(app core.App, e *core.ServeEvent) {
	e.Router.POST("/api/import/backup", func(re *core.RequestEvent) error {
		return importBackup(app, re)
	}).Bind(apis.RequireAuth())
}

// backupCore are the collections every version of the export has written, so a file
// without one of them is not a backup of the app. The newer ones may be missing.
var backupCore = []string{
	"platforms", "clients", "remittances", "imports", "expenses",
	"recurring_services", "profit_distributions", "tax_periods", "settings",
}

type backupDump map[string][]map[string]any

// readBackup reads the JSON of an export. `ignored` are the collections with records
// that this version does not have. Its errors are shown to the user.
func readBackup(body io.Reader) (dump backupDump, ignored []string, err error) {
	raw, err := io.ReadAll(body)
	if errors.Is(err, apis.ErrRequestEntityTooLarge) {
		return nil, nil, err
	}
	if err != nil {
		return nil, nil, errors.New("não foi possível ler o arquivo")
	}
	if !json.Valid(raw) || !utf8.Valid(raw) {
		return nil, nil, errors.New("o arquivo não é um JSON ou está incompleto")
	}
	errForeign := errors.New("o arquivo não é um backup do Earnport")
	var collections map[string]json.RawMessage
	if err := json.Unmarshal(raw, &collections); err != nil {
		return nil, nil, errForeign
	}
	for _, name := range backupCore {
		if _, ok := collections[name]; !ok {
			return nil, nil, errForeign
		}
	}
	dump = backupDump{}
	total := 0
	for _, c := range exportable {
		content, ok := collections[c.Name]
		if !ok {
			continue
		}
		var records []map[string]any
		if err := json.Unmarshal(content, &records); err != nil || slices.ContainsFunc(records, func(r map[string]any) bool { return r == nil }) {
			return nil, nil, errForeign
		}
		useCurrentCategory(c.Name, records)
		dump[c.Name] = records
		total += len(records)
		delete(collections, c.Name)
	}
	if total == 0 {
		return nil, nil, errors.New("o backup não tem nenhum registro")
	}
	for name, content := range collections {
		var records []json.RawMessage
		if json.Unmarshal(content, &records) == nil && len(records) > 0 {
			ignored = append(ignored, name)
		}
	}
	slices.Sort(ignored)
	return dump, ignored, nil
}

// useCurrentCategory gives the records of Pessoa Física from before the category "Reforma"
// became "Obra/Reforma" its new name, as the migration did to the stored ones.
func useCurrentCategory(collection string, records []map[string]any) {
	field, prefix := "category", ""
	switch collection {
	case "card_transactions_invest", "card_rules_invest", "account_transactions_invest", "account_rules_invest":
	case "recurring_rules_invest":
		field, prefix = "key", "category:"
	default:
		return
	}
	const old, current = "Reforma", "Obra/Reforma"
	// The key is unique: where the file has both, each stays.
	if prefix != "" && slices.ContainsFunc(records, func(r map[string]any) bool { return r[field] == prefix+current }) {
		return
	}
	for _, r := range records {
		if r[field] == prefix+old {
			r[field] = prefix + current
		}
	}
}

type importResult struct {
	Mode     string         `json:"mode"`
	Imported map[string]int `json:"imported"`
	Kept     map[string]int `json:"kept"` // append: already stored, so left as they were
	Copy     string         `json:"copy"` // the safety copy of what there was
}

func importBackup(app core.App, re *core.RequestEvent) error {
	mode := re.Request.URL.Query().Get("mode")
	if mode != "preview" && mode != "overwrite" && mode != "append" {
		return apis.NewBadRequestError("mode must be 'preview', 'overwrite' or 'append'", nil)
	}
	dump, ignored, err := readBackup(re.Request.Body)
	if errors.Is(err, apis.ErrRequestEntityTooLarge) {
		return apis.ErrRequestEntityTooLarge
	}
	if err != nil {
		return apis.NewBadRequestError(err.Error(), nil)
	}
	if mode == "preview" {
		preview, err := previewBackup(app, dump, ignored)
		if err != nil {
			return err
		}
		return re.JSON(http.StatusOK, preview)
	}

	result := importResult{Mode: mode, Imported: map[string]int{}, Kept: map[string]int{}}
	if result.Copy, err = createCopy(app, copyImport); err != nil {
		return apis.NewApiError(http.StatusUnprocessableEntity,
			"nada foi alterado: a cópia de segurança falhou, "+diskReason(err), nil)
	}
	err = app.RunInTransaction(func(tx core.App) error {
		if mode == "overwrite" {
			if err := wipe(tx); err != nil {
				return err
			}
		}
		if err := insertBackup(tx, dump, mode == "append", &result); err != nil {
			return err
		}
		return EnsureSettings(tx)
	})
	if err != nil {
		return apis.NewApiError(http.StatusUnprocessableEntity, "nada foi importado. "+err.Error(), nil)
	}
	return re.JSON(http.StatusOK, result)
}

// wipe deletes every record in reverse dependency order, so relations (e.g.
// remittances -> clients) are removed before their targets.
func wipe(tx core.App) error {
	for i := len(exportable) - 1; i >= 0; i-- {
		records, err := tx.FindAllRecords(exportable[i].Name)
		if err != nil {
			return err
		}
		for _, r := range records {
			if err := tx.Delete(r); err != nil {
				return err
			}
		}
	}
	return nil
}

// insertBackup stores the records of the file, keeping their ids so that relations
// stay intact. Appending skips what is already stored (see merger).
func insertBackup(tx core.App, dump backupDump, appending bool, result *importResult) error {
	// The stored record that stands for one of the file, by collection and id.
	storedAs := map[string]string{}
	for _, c := range exportable {
		col, err := tx.FindCollectionByNameOrId(c.Name)
		if err != nil {
			return err
		}
		var m *merger
		if appending {
			if m, err = newMerger(tx, c.Name, dump[c.Name]); err != nil {
				return err
			}
		}
		before, err := tx.CountRecords(col)
		if err != nil {
			return err
		}
		for i, data := range dump[c.Name] {
			rec := backupRecord(col, data, storedAs)
			if m != nil {
				if id, stored := m.find(rec); stored {
					storedAs[col.Id+rec.Id] = id
					result.Kept[c.Name]++
					continue
				}
			}
			if err := tx.Save(rec); err != nil {
				return fmt.Errorf("%s, registro %d: %s", c.Label, i+1, saveReason(err))
			}
			if m != nil {
				m.added(rec)
			}
		}
		// Not one by one: a quarter that comes twice is stored once (keepOnePeriod).
		after, err := tx.CountRecords(col)
		if err != nil {
			return err
		}
		if after > before {
			result.Imported[c.Name] = int(after - before)
		}
	}
	return nil
}

// backupRecord turns a record of the file into one to save. Fields the schema does
// not have are left out.
func backupRecord(col *core.Collection, data map[string]any, storedAs map[string]string) *core.Record {
	rec := core.NewRecord(col)
	if id, _ := data["id"].(string); id != "" {
		rec.Set("id", id)
	}
	for _, f := range col.Fields {
		n := f.GetName()
		v, ok := data[n]
		if n == "id" || !ok {
			continue
		}
		switch f := f.(type) {
		// Autodate fields ignore Set. The dates are kept because `created` tells a
		// statement imported halfway through its month from a complete one.
		case *core.AutodateField:
			if date, err := types.ParseDateTime(v); err == nil && !date.IsZero() {
				rec.SetRaw(n, date)
			}
			continue
		case *core.RelationField:
			if id, _ := v.(string); storedAs[f.CollectionId+id] != "" {
				v = storedAs[f.CollectionId+id]
			}
		}
		rec.Set(n, v)
	}
	return rec
}

// uniqueKeys are the fields that identify a record besides its id: what the database
// keeps unique, a quarter's taxes and, with no field, the settings, a single record.
var uniqueKeys = map[string][]string{
	"settings":               {},
	"settings_invest":        {},
	"tax_periods":            {"year", "quarter"},
	"account_rules":          {"party"},
	"fiis_invest":            {"ticker"},
	"card_invoices_invest":   {"month"},
	"card_rules_invest":      {"merchant"},
	"account_rules_invest":   {"party"},
	"recurring_rules_invest": {"key"},
}

// rowKeys tell the rows that may repeat and get a new id whenever their statement is
// imported again: as many equal ones as are stored are taken as the same.
var rowKeys = map[string][]string{
	"account_transactions":        {"date", "description", "amount"},
	"account_transactions_invest": {"date", "description", "amount", "balance"},
	"broker_transactions_invest":  {"date", "description", "amount", "balance"},
	"fii_dividends_invest":        {"fii", "payment_date", "amount"},
}

func recordKey(r *core.Record, fields []string) string {
	values := make([]string, len(fields))
	for i, f := range fields {
		values[i] = r.GetString(f)
	}
	return strings.Join(values, "|")
}

// merger finds the records of a file that are already stored. What is stored always
// wins: appending never changes a record, the settings included.
type merger struct {
	ids      map[string]bool
	unique   []string          // fields, nil when only the id identifies
	byKey    map[string]string // unique key -> id
	repeated []string          // fields, nil when rows are told by id
	rows     map[string]int    // stored rows not yet found in the file
	invoices map[string]bool   // with purchases stored: an invoice comes whole or not at all
}

func newMerger(app core.App, name string, file []map[string]any) (*merger, error) {
	records, err := app.FindAllRecords(name)
	if err != nil {
		return nil, err
	}
	m := &merger{
		ids: map[string]bool{}, unique: uniqueKeys[name], byKey: map[string]string{},
		repeated: rowKeys[name], rows: map[string]int{}, invoices: map[string]bool{},
	}
	byId := map[string]*core.Record{}
	for _, r := range records {
		m.ids[r.Id] = true
		byId[r.Id] = r
		m.added(r)
		if m.repeated != nil {
			m.rows[recordKey(r, m.repeated)]++
		}
		if name == "card_transactions_invest" {
			m.invoices[r.GetString("invoice")] = true
		}
	}
	// A row found by its id is not there for another equal one.
	if m.repeated != nil {
		for _, data := range file {
			id, _ := data["id"].(string)
			if r := byId[id]; r != nil {
				m.rows[recordKey(r, m.repeated)]--
			}
		}
	}
	return m, nil
}

// find returns the id of the stored record that stands for this one, "" for a row.
func (m *merger) find(r *core.Record) (string, bool) {
	if m.ids[r.Id] {
		return r.Id, true
	}
	if m.unique != nil {
		id, ok := m.byKey[recordKey(r, m.unique)]
		return id, ok
	}
	if m.repeated != nil {
		if key := recordKey(r, m.repeated); m.rows[key] > 0 {
			m.rows[key]--
			return "", true
		}
	}
	return "", m.invoices[r.GetString("invoice")]
}

func (m *merger) added(r *core.Record) {
	if m.unique != nil {
		m.byKey[recordKey(r, m.unique)] = r.Id
	}
}

type previewRow struct {
	Name   string `json:"name"`
	Label  string `json:"label"`
	File   int    `json:"file"`
	Stored int    `json:"stored"`
	Adds   int    `json:"adds"` // records that appending would add
}

type backupPreview struct {
	Collections []previewRow `json:"collections"`
	Ignored     []string     `json:"ignored"`      // in the file, unknown to this version
	AppendError string       `json:"append_error"` // why appending would fail, "" when it would not
	FileDate    string       `json:"file_date"`    // latest change to a record, "" when unknown
	StoredDate  string       `json:"stored_date"`
}

// previewBackup sets what the file holds beside what is stored.
func previewBackup(app core.App, dump backupDump, ignored []string) (backupPreview, error) {
	p := backupPreview{Ignored: append([]string{}, ignored...)}
	latest := func(date *string, value any) {
		if d, err := types.ParseDateTime(value); err == nil && !d.IsZero() && d.String() > *date {
			*date = d.String()
		}
	}
	adds, err := tryAppend(app, dump)
	if err != nil {
		p.AppendError = err.Error()
	}
	for _, c := range exportable {
		records, err := app.FindAllRecords(c.Name)
		if err != nil {
			return p, err
		}
		for _, r := range records {
			latest(&p.StoredDate, r.GetString("updated"))
		}
		for _, r := range dump[c.Name] {
			latest(&p.FileDate, r["updated"])
		}
		p.Collections = append(p.Collections, previewRow{c.Name, c.Label, len(dump[c.Name]), len(records), adds[c.Name]})
	}
	return p, nil
}

// tryAppend appends the file and undoes it, to tell how many records of each
// collection it adds.
func tryAppend(app core.App, dump backupDump) (map[string]int, error) {
	undo := errors.New("only a rehearsal")
	result := importResult{Imported: map[string]int{}, Kept: map[string]int{}}
	err := app.RunInTransaction(func(tx core.App) error {
		if err := insertBackup(tx, dump, true, &result); err != nil {
			return err
		}
		return undo
	})
	if !errors.Is(err, undo) {
		return nil, err
	}
	return result.Imported, nil
}

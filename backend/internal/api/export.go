package api

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type exportCollection struct {
	Name  string `json:"name"`
	Label string `json:"label"` // as Config > Dados names it
}

// exportable lists the business collections safe to export, a collection after the
// ones it refers to. System/auth collections (users, _superusers, ...) are
// intentionally excluded so secrets like password hashes are never dumped.
var exportable = []exportCollection{
	{"platforms", "Plataformas"},
	{"clients", "Clientes"},
	{"remittances", "Remessas"},
	{"imports", "Notas Fiscais"},
	{"expenses", "Despesas"},
	{"recurring_services", "Vencimentos"},
	{"profit_distributions", "Distribuição de Lucros"},
	{"tax_periods", "Impostos (períodos)"},
	{"account_transactions", "Conta: lançamentos (CNPJ)"},
	{"account_rules", "Conta: marcações por nome (CNPJ)"},
	{"settings", "Configurações (CNPJ)"},
	// Pessoa Física module (see migrations/1751920000_invest.go).
	{"investments_invest", "Investimentos (CPF)"},
	{"settings_invest", "Configurações (CPF)"},
	{"fiis_invest", "FIIs (CPF)"},
	{"fii_dividends_invest", "Proventos digitados de FIIs (CPF)"},
	{"card_invoices_invest", "Cartão: faturas (CPF)"},
	{"card_transactions_invest", "Cartão: compras (CPF)"},
	{"card_rules_invest", "Cartão: categorias por loja (CPF)"},
	{"account_transactions_invest", "Conta: lançamentos (CPF)"},
	{"account_rules_invest", "Conta: categorias por nome (CPF)"},
	{"recurring_rules_invest", "Previsão: repete ou avulso (CPF)"},
	{"broker_transactions_invest", "Corretora: lançamentos (CPF)"},
}

// registerExportRoutes wires the data-export endpoints.
//
//	GET /api/export/collections -> what can be exported, with its name on the screen
//	GET /api/export/backup      -> full JSON dump of every business collection
//	GET /api/export/csv/{name}  -> a single collection as CSV
func registerExportRoutes(app core.App, e *core.ServeEvent) {
	e.Router.GET("/api/export/collections", func(re *core.RequestEvent) error {
		return re.JSON(http.StatusOK, exportable)
	}).Bind(apis.RequireAuth())

	e.Router.GET("/api/export/backup", func(re *core.RequestEvent) error {
		dump := make(map[string]any, len(exportable))
		for _, c := range exportable {
			records, err := app.FindAllRecords(c.Name)
			if err != nil {
				return err
			}
			dump[c.Name] = records
		}
		re.Response.Header().Set("Content-Disposition", `attachment; filename="earnport-backup.json"`)
		return re.JSON(http.StatusOK, dump)
	}).Bind(apis.RequireAuth())

	e.Router.GET("/api/export/csv/{name}", func(re *core.RequestEvent) error {
		name := re.Request.PathValue("name")
		if !slices.ContainsFunc(exportable, func(c exportCollection) bool { return c.Name == name }) {
			return apis.NewNotFoundError("unknown collection", nil)
		}
		csvBytes, err := collectionToCSV(app, name)
		if err != nil {
			return err
		}
		re.Response.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.csv"`, name))
		return re.Blob(http.StatusOK, "text/csv; charset=utf-8", csvBytes)
	}).Bind(apis.RequireAuth())
}

func collectionToCSV(app core.App, name string) ([]byte, error) {
	collection, err := app.FindCollectionByNameOrId(name)
	if err != nil {
		return nil, err
	}

	// Columns are the collection fields in schema order ("id" is already
	// included among them in PocketBase v0.23+).
	fields := collection.Fields
	columns := make([]string, len(fields))
	for i, f := range fields {
		columns[i] = f.GetName()
	}

	records, err := app.FindAllRecords(name)
	if err != nil {
		return nil, err
	}

	// A relation column holds record ids, which mean nothing in a spreadsheet,
	// so it is written as the related record's presentable value instead
	// ("Deel", not the platform's id). The JSON backup keeps the ids.
	labels := map[string]map[string]string{}
	for _, f := range fields {
		if rel, ok := f.(*core.RelationField); ok {
			if labels[f.GetName()], err = relationLabels(app, rel.CollectionId); err != nil {
				return nil, err
			}
		}
	}

	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	if err := w.Write(columns); err != nil {
		return nil, err
	}
	for _, r := range records {
		row := make([]string, len(columns))
		for i, name := range columns {
			if byId, ok := labels[name]; ok {
				ids := r.GetStringSlice(name)
				names := make([]string, len(ids))
				for j, id := range ids {
					if names[j] = byId[id]; names[j] == "" {
						names[j] = id
					}
				}
				row[i] = strings.Join(names, ", ")
				continue
			}
			row[i] = fmt.Sprintf("%v", r.Get(name))
		}
		if err := w.Write(row); err != nil {
			return nil, err
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// relationLabels maps every record id of a collection to its presentable text
// fields joined by a space, falling back to the id when none is set.
func relationLabels(app core.App, collectionId string) (map[string]string, error) {
	col, err := app.FindCollectionByNameOrId(collectionId)
	if err != nil {
		return nil, err
	}
	var presentable []string
	for _, f := range col.Fields {
		if tf, ok := f.(*core.TextField); ok && tf.Presentable {
			presentable = append(presentable, f.GetName())
		}
	}
	records, err := app.FindAllRecords(col)
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(records))
	for _, r := range records {
		parts := make([]string, 0, len(presentable))
		for _, n := range presentable {
			if v := r.GetString(n); v != "" {
				parts = append(parts, v)
			}
		}
		if len(parts) == 0 {
			out[r.Id] = r.Id
			continue
		}
		out[r.Id] = strings.Join(parts, " ")
	}
	return out, nil
}

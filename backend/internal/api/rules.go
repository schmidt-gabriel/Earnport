package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// The category of a name, as the frontend writes it: partyKey for the account and
// merchantKey for the card.
type nameRule struct {
	Name     string `json:"name"`
	Category string `json:"category"`
}

// registerRuleRoutes wires the categories given to many names at once in Pendências. One
// transaction, which /api/batch does not take beyond 50 records.
//
//	POST /api/account/rules {rules: [{name, category}]} -> {created, kept}
//	POST /api/card/rules    the same, by merchant
func registerRuleRoutes(app core.App, e *core.ServeEvent) {
	for path, where := range map[string][2]string{
		"/api/account/rules": {"account_rules_invest", "party"},
		"/api/card/rules":    {"card_rules_invest", "merchant"},
	} {
		e.Router.POST(path, func(re *core.RequestEvent) error {
			var in struct {
				Rules []nameRule `json:"rules"`
			}
			if err := json.NewDecoder(re.Request.Body).Decode(&in); err != nil {
				return apis.NewBadRequestError("invalid JSON body", err)
			}
			if len(in.Rules) == 0 {
				return apis.NewBadRequestError("nenhum nome para categorizar", nil)
			}
			created, err := createRules(app, where[0], where[1], in.Rules)
			if err != nil {
				return apis.NewApiError(http.StatusUnprocessableEntity, err.Error(), nil)
			}
			return re.JSON(http.StatusOK, map[string]any{"created": created, "kept": len(in.Rules) - created})
		}).Bind(apis.RequireAuth())
	}
}

// createRules gives each name its category, all or nothing. A name that has one already
// keeps it: it was answered somewhere else in the meantime.
func createRules(app core.App, collection, field string, rules []nameRule) (created int, err error) {
	err = app.RunInTransaction(func(tx core.App) error {
		created = 0
		col, err := tx.FindCollectionByNameOrId(collection)
		if err != nil {
			return err
		}
		for _, rule := range rules {
			if strings.TrimSpace(rule.Category) == "" {
				return fmt.Errorf("%s: sem categoria", rule.Name)
			}
			_, err := tx.FindFirstRecordByData(collection, field, rule.Name)
			if err == nil {
				continue
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			r := core.NewRecord(col)
			r.Set(field, rule.Name)
			r.Set("category", rule.Category)
			if err := tx.Save(r); err != nil {
				return fmt.Errorf("%s: %s", rule.Name, saveReason(err))
			}
			created++
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return created, nil
}

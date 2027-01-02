package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

func TestCreateRules(t *testing.T) {
	app := newTestApp(t)
	const collection = "account_rules_invest"
	create := func(rules ...nameRule) (int, error) { return createRules(app, collection, "party", rules) }
	categoryOf := func(name string) string {
		t.Helper()
		r, err := app.FindFirstRecordByData(collection, "party", name)
		if err != nil {
			t.Fatal(err)
		}
		return r.GetString("category")
	}

	// More than /api/batch takes, and each direction with its own category.
	many := []nameRule{{"in:LOJA 0", "Renda"}}
	for i := range 170 {
		many = append(many, nameRule{fmt.Sprintf("out:LOJA %d", i), "Compras"})
	}
	if created, err := create(many...); err != nil || created != 171 {
		t.Fatalf("created = %d, %v, want 171", created, err)
	}
	if in, out := categoryOf("in:LOJA 0"), categoryOf("out:LOJA 0"); in != "Renda" || out != "Compras" {
		t.Errorf("categories = %q and %q", in, out)
	}

	// One answered in the meantime stays as it is.
	if created, err := create(nameRule{"out:LOJA 1", "Casa"}, nameRule{"out:NOVA", "Casa"}); err != nil || created != 1 {
		t.Fatalf("created = %d, %v, want 1", created, err)
	}
	if got := categoryOf("out:LOJA 1"); got != "Compras" {
		t.Errorf("a name with a category got %q", got)
	}

	// A bad one saves none.
	for _, category := range []string{"", " \t"} {
		if created, err := create(nameRule{"out:BOA", "Casa"}, nameRule{"out:SEM", category}); err == nil || created != 0 {
			t.Errorf("a name with the category %q should fail, created = %d", category, created)
		}
	}
	if got := countRecords(t, app, collection); got != 172 {
		t.Errorf("rules = %d, want 172", got)
	}
}

func TestRuleRoutes(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	token, err := superuser(t, app, testEmail).NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	registerRuleRoutes(app, &core.ServeEvent{App: app, Router: router})
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	for path, collection := range map[string]string{
		"/api/account/rules": "account_rules_invest",
		"/api/card/rules":    "card_rules_invest",
	} {
		for _, c := range []struct {
			body, token string
			want, saved int
		}{
			{`{"rules":[{"name":"LOJA","category":"Compras"}]}`, "", http.StatusUnauthorized, 0},
			{`{"rules":`, token, http.StatusBadRequest, 0},
			{`{"rules":[]}`, token, http.StatusBadRequest, 0},
			{`{"rules":[{"name":"LOJA","category":"Compras"},{"name":"BAR","category":" "}]}`, token, http.StatusUnprocessableEntity, 0},
			{`{"rules":[{"name":"LOJA","category":"Compras"}]}`, token, http.StatusOK, 1},
		} {
			request := httptest.NewRequest(http.MethodPost, path, strings.NewReader(c.body))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", c.token)
			answer := httptest.NewRecorder()
			mux.ServeHTTP(answer, request)
			if answer.Code != c.want {
				t.Errorf("%s %s = %d, want %d", path, c.body, answer.Code, c.want)
			}
			if got := countRecords(t, app, collection); got != c.saved {
				t.Errorf("%s %s: %d rules, want %d", path, c.body, got, c.saved)
			}
		}
	}
}

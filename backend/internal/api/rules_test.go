package api

import (
	"fmt"
	"testing"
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
	if created, err := create(nameRule{"out:BOA", "Casa"}, nameRule{"out:SEM", ""}); err == nil || created != 0 {
		t.Errorf("a name without a category should fail, created = %d", created)
	}
	if got := countRecords(t, app, collection); got != 172 {
		t.Errorf("rules = %d, want 172", got)
	}
}

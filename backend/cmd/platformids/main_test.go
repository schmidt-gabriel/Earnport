package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestConvert(t *testing.T) {
	in := `{
	  "platforms": [{"id": "p1", "name": "Deel", "active": true}],
	  "clients": [{"id": "c1", "default_platform": "Deel"}, {"id": "c2", "default_platform": ""}],
	  "remittances": [{"id": "r1", "platform": "Deel", "amount_usd": 6500.5}],
	  "imports": [{"id": "i1", "platform": "Higlobal"}, {"id": "i2", "platform": "p1"}]
	}`
	var out bytes.Buffer
	created, err := run(strings.NewReader(in), &out)
	if err != nil {
		t.Fatal(err)
	}
	if len(created) != 1 || created[0] != "Higlobal" {
		t.Fatalf("created %v, want [Higlobal]", created)
	}

	var d dump
	if err := json.Unmarshal(out.Bytes(), &d); err != nil {
		t.Fatal(err)
	}
	if len(d["platforms"]) != 2 {
		t.Fatalf("platforms = %v", d["platforms"])
	}
	added := d["platforms"][1]
	if added["name"] != "Higlobal" || added["active"] != false {
		t.Errorf("added platform = %v", added)
	}
	newId := added["id"].(string)

	checks := []struct {
		got, want any
		what      string
	}{
		{d["clients"][0]["default_platform"], "p1", "client default"},
		{d["clients"][1]["default_platform"], "", "empty client default"},
		{d["remittances"][0]["platform"], "p1", "remittance"},
		{d["imports"][0]["platform"], newId, "import with unknown name"},
		{d["imports"][1]["platform"], "p1", "import already holding an id"},
	}
	for _, c := range checks {
		if c.got != c.want {
			t.Errorf("%s = %v, want %v", c.what, c.got, c.want)
		}
	}
	if !strings.Contains(out.String(), "6500.5") {
		t.Error("amounts should be written back unchanged")
	}
}

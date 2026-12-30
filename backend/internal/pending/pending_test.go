package pending

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"testing"
	"time"
	_ "time/tzdata"
)

// fixture is what `npm run bundle:pending` writes: invented data with every kind of
// line and what the rules answer to it in node.
type fixture struct {
	Data  map[string]json.RawMessage
	Cases []struct {
		Zone, Today, Side string
		Items             any
		Count             Side
	}
}

func readFixture(t *testing.T) (f fixture) {
	t.Helper()
	raw, err := os.ReadFile("testdata/pending.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	if len(f.Cases) == 0 {
		t.Fatal("no cases")
	}
	return f
}

func inZone(t *testing.T, zone string) {
	t.Helper()
	loc, err := time.LoadLocation(zone)
	if err != nil {
		t.Fatal(err)
	}
	old := time.Local
	time.Local = loc
	t.Cleanup(func() { time.Local = old })
}

// The rules answer the same here as in node, to the last field of every line.
func TestBundleAnswersAsNode(t *testing.T) {
	f := readFixture(t)
	for _, c := range f.Cases {
		t.Run(c.Zone+" "+c.Today+" "+c.Side, func(t *testing.T) {
			inZone(t, c.Zone)
			rules, stop, err := load(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			defer stop()
			var items any
			if err := rules.call(&items, "items", c.Side, string(f.Data[c.Side]), c.Today); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(items, c.Items) {
				got, _ := json.MarshalIndent(items, "", " ")
				t.Errorf("the lines differ from node's, got %s", got)
			}
			var count Side
			if err := rules.call(&count, "count", c.Side, string(f.Data[c.Side]), c.Today); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(count, c.Count) {
				t.Errorf("count = %+v, want %+v", count, c.Count)
			}
		})
	}
}

func TestStopsWhenTheTimeIsOver(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	rules, stop, err := load(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	if _, err := rules.vm.RunString("for (;;) {}"); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("err = %v, want the deadline", err)
	}
}

func TestBrokenDataIsAnError(t *testing.T) {
	rules, stop, err := load(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	var count Side
	if err := rules.call(&count, "count", "pj", "{}", "2026-10-15"); err == nil {
		t.Error("expected an error with no lists")
	}
	if _, err := rules.vm.RunString("(function f() { f() })()"); err == nil {
		t.Error("expected an error from endless recursion")
	}
}

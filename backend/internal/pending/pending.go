// Package pending counts what the Pendências page of the app lists, finds the bills Geral
// has as due and tells which titles are still held. It has no rule of its own: it runs the
// TypeScript of the frontend, bundled in bundle.js by
// `npm run bundle:pending` (entry: frontend/src/lib/pendingBundle.ts).
package pending

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"

	"github.com/dop251/goja"
	"github.com/pocketbase/pocketbase/core"
)

//go:embed bundle.js
var bundle string

var program = goja.MustCompile("bundle.js", bundle, true)

// Side is how many items each page of a side has. It carries nothing else about them.
type Side struct {
	Name  string `json:"name"`  // as the app names it, "CNPJ"
	Route string `json:"route"` // of its Pendências
	Pages []Page `json:"pages"` // in the order of Pendências, none empty
}

type Page struct {
	Page  string `json:"page"` // as the menu names it, "Despesas"
	Count int    `json:"count"`
}

// Due is the company bills to announce on a day, those due first coming first.
type Due struct {
	Route string `json:"route"` // of the page that lists them
	Bills []Bill `json:"bills"`
}

// Bill tells which one it is, by its id, and nothing else about it.
type Bill struct {
	Key  string `json:"key"`  // "service:<id>", "expense:<id>", "darf:2026-3:IRPJ"
	Date string `json:"date"` // due, "YYYY-MM-DD"
	Days int    `json:"days"` // left until then
}

// Check counts what is pending on a side, "pj" or "pf", on a day ("YYYY-MM-DD", local).
// It takes seconds and stops when ctx is done.
func Check(ctx context.Context, app core.App, side, today string) (result Side, err error) {
	err = ask(ctx, app, side, func(r rules, data string) error {
		return r.call(&result, "count", side, data, today)
	})
	return result, err
}

// Bills finds the company bills to announce on a day, as Geral lists them. `assess` gives
// the tax assessment of a year, what /api/tax/compute answers with preview.
func Bills(ctx context.Context, app core.App, today string, assess func(year int) (any, error)) (result Due, err error) {
	err = ask(ctx, app, "pj", func(r rules, data string) error {
		var year int
		if err := r.call(&year, "forecastYear", today); err != nil {
			return err
		}
		assessed, err := assess(year)
		if err != nil {
			return err
		}
		forecast, err := json.Marshal(assessed)
		if err != nil {
			return err
		}
		return r.call(&result, "bills", data, today, string(forecast))
	})
	return result, err
}

// Held returns the ids of the titles of Renda Fixa and Tesouro not redeemed yet on a day.
func Held(ctx context.Context, app core.App, today string) (ids []string, err error) {
	err = ask(ctx, app, "pf", func(r rules, data string) error {
		return r.call(&ids, "held", data, today)
	})
	return ids, err
}

// ask runs the rules over everything stored of a side.
func ask(ctx context.Context, app core.App, side string, question func(r rules, data string) error) (err error) {
	// A panic would take the server down, as this runs in the background.
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	rules, stop, err := load(ctx)
	if err != nil {
		return err
	}
	defer stop()

	var lists []struct{ Name, Collection, Sort string }
	if err := rules.call(&lists, "lists", side); err != nil {
		return err
	}
	stored := make(map[string][]*core.Record, len(lists))
	for _, l := range lists {
		if err := ctx.Err(); err != nil {
			return err
		}
		records, err := app.FindRecordsByFilter(l.Collection, "", l.Sort, 0, 0)
		if err != nil {
			return fmt.Errorf("%s: %w", l.Collection, err)
		}
		stored[l.Name] = records
	}
	// As JSON, the way the browser gets them: as Go values the dates would not be text.
	data, err := json.Marshal(stored)
	if err != nil {
		return err
	}
	return question(rules, string(data))
}

type rules struct{ vm *goja.Runtime }

// load runs the bundle in a runtime of its own, interrupted when ctx is done.
func load(ctx context.Context) (rules, func() bool, error) {
	vm := goja.New()
	// Endless recursion becomes an error instead of exhausting the memory.
	vm.SetMaxCallStackSize(2000)
	stop := context.AfterFunc(ctx, func() { vm.Interrupt(ctx.Err()) })
	if _, err := vm.RunProgram(program); err != nil {
		stop()
		return rules{}, nil, err
	}
	return rules{vm}, stop, nil
}

// call runs one of the functions the bundle exports and decodes what it returns.
func (r rules) call(result any, name string, args ...any) error {
	fn, ok := goja.AssertFunction(r.vm.Get("pending").ToObject(r.vm).Get(name))
	if !ok {
		return fmt.Errorf("bundle.js has no %s", name)
	}
	values := make([]goja.Value, len(args))
	for i, arg := range args {
		values[i] = r.vm.ToValue(arg)
	}
	out, err := fn(goja.Undefined(), values...)
	if err != nil {
		return err
	}
	text, err := json.Marshal(out)
	if err != nil {
		return err
	}
	return json.Unmarshal(text, result)
}

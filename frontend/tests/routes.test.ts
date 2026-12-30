import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { moduleOf } from "../src/lib/mode";
import { ROUTES, cleanPath, redirectOf } from "../src/lib/routes";

const pages = (["pj", "pf"] as const).flatMap((side) => Object.values(ROUTES[side]).map((path) => [side, path] as const));

test("a page is under its side, written as the router compares it", () => {
  for (const [side, path] of pages) {
    assert.match(path, new RegExp(`^/${side}/[a-z]+(-[a-z]+)*$`));
    assert.equal(moduleOf(path), side);
    assert.equal(cleanPath(path), path);
  }
  assert.equal(new Set(pages.map(([, path]) => path)).size, pages.length);
});

test("the root opens the side last used, a bare side its own Geral", () => {
  assert.equal(redirectOf("/", "", "pj"), "/pj/geral");
  assert.equal(redirectOf("/", "", "pf"), "/pf/geral");
  assert.equal(redirectOf("/pj", "", "pf"), "/pj/geral");
  assert.equal(redirectOf("/pf", "", "pj"), "/pf/geral");
});

test("the CNPJ pages that were at the root lead to their new address", () => {
  const moved = {
    "/remessas": "/pj/remessas",
    "/importacoes": "/pj/notas-fiscais",
    "/despesas": "/pj/despesas",
    "/conta": "/pj/conta",
    "/lucros": "/pj/lucros",
    "/impostos": "/pj/impostos",
    "/comparativo": "/pj/comparativo",
    "/pendencias": "/pj/pendencias",
  };
  for (const [old, path] of Object.entries(moved)) {
    // Whatever the side in use, and as loosely as the router matches.
    for (const from of [old, `${old}/`, old.toUpperCase()]) assert.equal(redirectOf(from, "?p=2026-03", "pf"), path);
    assert.ok(pages.some(([, page]) => page === path));
  }
});

test("an old link to a title of Renda Fixa still opens it", () => {
  assert.equal(redirectOf("/pf", "?t=abc", "pj"), "/pf/renda-fixa");
  assert.equal(redirectOf("/pf/", "?new=1", "pj"), "/pf/renda-fixa");
  assert.equal(redirectOf("/pf", "?p=2026-03", "pj"), "/pf/geral");
});

test("an unknown address opens the side last used", () => {
  for (const path of ["/nada", "/index.html", "/pj/nada", "/pf/nada", "/conta/nada", "//conta", "/__proto__"]) {
    assert.equal(redirectOf(path, "", "pj"), "/pj/geral");
    assert.equal(redirectOf(path, "", "pf"), "/pf/geral");
  }
});

test("case and slashes at the end do not count", () => {
  assert.equal(cleanPath("/PF/Geral/"), "/pf/geral");
  assert.equal(cleanPath("/CONFIG/Dados//"), "/config/dados");
});

// The components are not loaded here (no JSX), so these two read their source.
const source = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const names = (file: string, pattern: RegExp) => [...source(file).matchAll(pattern)].map((m) => m[1]).sort();
const every = (["pj", "pf"] as const).flatMap((side) => Object.keys(ROUTES[side]).map((name) => `${side}.${name}`)).sort();

test("every address has a page, and only one", () => {
  assert.deepEqual(names("App.tsx", /<Route path=\{(\w+\.\w+)\} element=/g), every);
});

test("the menu lists every page once, and nothing else", () => {
  // Pendências has a row of its own.
  assert.deepEqual(names("components/Layout.tsx", /\{ to: (.+?),/g).filter((to) => !to.startsWith("ROUTES[mode]") && !to.startsWith("`/config/")), every.filter((name) => !name.endsWith(".pending")));
});

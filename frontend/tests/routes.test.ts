import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { moduleOf } from "../src/lib/mode";
import { keepPicked, pickedOn, visitPage } from "../src/lib/picked";
import { PAGE_NAME, ROUTES, appOrigin, backTarget, cleanPath, lastPageOf, redirectOf } from "../src/lib/routes";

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

const at = (pathname: string, search = "", hash = "") => ({ pathname, search, hash });

test("Voltar leads to the last page outside Config, whole", () => {
  let last = "";
  for (const page of [at("/pj/conta"), at("/pf/cartao", "?p=2026-03", "#h"), at("/config"), at("/config/clientes"), at("/config/dados", "?x=1")]) {
    last = lastPageOf(last, page);
  }
  assert.equal(backTarget(last, "pj"), "/pf/cartao?p=2026-03#h");
});

test("Voltar has the side last used when nothing came before Config", () => {
  const last = lastPageOf("", at("/config/dados"));
  assert.equal(backTarget(last, "pj"), "/pj/geral");
  assert.equal(backTarget(last, "pf"), "/pf/geral");
});

test("a picked period waits for its page until another one is seen", () => {
  visitPage("/pf/cartao");
  keepPicked("/pf/cartao", "2026-03");
  visitPage("/pf/cartao");
  assert.equal(pickedOn("/pf/cartao"), "2026-03");
  assert.equal(pickedOn("/pf/conta"), "");
  visitPage("/pj/conta");
  visitPage("/pf/cartao");
  assert.equal(pickedOn("/pf/cartao"), "");
});

test("the address of the app is its origin, whatever page was pasted", () => {
  assert.equal(appOrigin(" https://Earnport.example.com/pj/geral?p=2026 "), "https://earnport.example.com");
  assert.equal(appOrigin("http://192.168.0.10:5173/"), "http://192.168.0.10:5173");
  assert.equal(appOrigin("  "), "");
  for (const wrong of ["earnport.example.com", "ftp://example.com", "javascript:alert(1)", "https://"]) {
    assert.equal(appOrigin(wrong), null, wrong);
  }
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
  assert.deepEqual(names("components/Layout.tsx", /\bitem\((p[jf]\.\w+),/g), every.filter((name) => !name.endsWith(".pending")));
  for (const [, path] of pages) assert.ok(PAGE_NAME[path], path);
  assert.equal(Object.keys(PAGE_NAME).length, pages.length);
});

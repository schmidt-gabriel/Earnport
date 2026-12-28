import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { pb } from "../lib/pb";
import { useCollection } from "../lib/useCollection";
import { applyTheme } from "../lib/theme";
import { modeHome, moduleOf, saveMode, type Mode, type Module } from "../lib/mode";
import { useNumberFormat } from "../lib/useNumberFormat";
import { configGroups } from "../pages/Config";

// Pages with a year or month period, separated from the annual ones.
const navMonthly = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/remessas", label: "Remessas", newTo: "/remessas?new=1" },
  { to: "/importacoes", label: "Notas Fiscais", newTo: "/importacoes?new=1" },
  { to: "/despesas", label: "Despesas", newTo: "/despesas?new=1" },
  { to: "/conta", label: "Conta", newTo: "/conta?new=1" },
];
const navAnnual = [
  { to: "/lucros", label: "Distribuição de Lucros", newTo: "/lucros?new=1" },
  { to: "/impostos", label: "Impostos" },
  { to: "/comparativo", label: "Comparativo" },
];

// Pessoa Física: a separate app sharing the same DB (collections suffixed
// `_invest`).
const navInvestments = [
  { to: "/pf/conta-investimento", label: "Conta investimento", end: true, newTo: "/pf/conta-investimento?new=1" },
  { to: "/pf", label: "Renda Fixa", end: true, newTo: "/pf?new=1" },
  { to: "/pf/tesouro", label: "Tesouro Direto", end: true, newTo: "/pf/tesouro?new=1" },
  { to: "/pf/fiis", label: "Fundos Imobiliários", end: true, newTo: "/pf/fiis?new=1" },
];
const navAccount = [
  { to: "/pf/conta", label: "Conta", end: true, newTo: "/pf/conta?new=1" },
  { to: "/pf/cartao", label: "Cartão", end: true, newTo: "/pf/cartao?new=1" },
  { to: "/pf/previsao", label: "Previsão", end: true },
];
const navPF: NavGroup[] = [
  { items: [{ to: "/pf/geral", label: "Geral", end: true }] },
  { label: "Investimentos", items: navInvestments },
  { label: "Conta", items: navAccount },
];

// Config: a module of its own, belonging to neither side.
const navConfig: NavGroup[] = configGroups.map((g) => ({
  label: g.label,
  items: g.sections.map((s) => ({ to: `/config/${s.key}`, label: s.label, end: true })),
}));

const TITLES: Record<Module, string> = {
  pj: "Earnport · CNPJ",
  pf: "Earnport · PF",
  config: "Earnport · Config",
};

type NavItem = { to: string; label: string; end?: boolean; newTo?: string };
type NavGroup = { label?: string; items: NavItem[] };

// Name of a page, for the top bar.
const navAll: NavItem[] = [...navMonthly, ...navAnnual, ...[...navPF, ...navConfig].flatMap((g) => g.items)];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `block rounded-lg py-2 pl-3 pr-8 text-sm font-medium max-lg:py-2.5 max-lg:pr-12 ${
    isActive
      ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
      : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
  }`;

// Each row that can create a record carries a "+" at its right edge. It is
// hidden until the pointer is over the row (or the button takes keyboard
// focus, so it stays reachable without a mouse) and goes solid on hover; a touch
// screen always shows it. It sits beside the link, not inside it, so the two targets stay separate.
function NavRow({ item }: { item: NavItem }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = item.end ? pathname === item.to : pathname.startsWith(item.to);
  return (
    <div className="group relative">
      <NavLink to={item.to} end={item.end} className={linkClass}>
        {item.label}
      </NavLink>
      {item.newTo && (
        <button
          onClick={() => navigate(item.newTo!)}
          aria-label={`Novo registro em ${item.label}`}
          title={`Novo registro em ${item.label}`}
          className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 opacity-0 transition max-lg:right-0 max-lg:p-3.25 pointer-coarse:opacity-60 group-hover:opacity-50 hover:opacity-100 focus-visible:opacity-100 ${
            active
              ? "text-white hover:bg-white/20 dark:text-neutral-900 dark:hover:bg-black/15"
              : "text-neutral-500 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-700"
          }`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      )}
    </div>
  );
}

// PJ / PF switch, at the very top of the page. It just navigates: the mode is
// read back from the route (see lib/mode.ts). In Config neither is selected.
function ModeSwitch({ mode }: { mode: Module }) {
  const navigate = useNavigate();
  const options: { key: Mode; label: string }[] = [
    { key: "pj", label: "CNPJ" },
    { key: "pf", label: "Pessoa Física" },
  ];
  return (
    <div
      role="tablist"
      aria-label="Modalidade"
      className="flex gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800"
    >
      {options.map((o) => (
        <button
          key={o.key}
          role="tab"
          aria-selected={mode === o.key}
          onClick={() => {
            saveMode(o.key);
            navigate(modeHome(o.key));
          }}
          className={`flex-1 whitespace-nowrap rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors max-lg:py-2.5 max-lg:text-sm ${
            mode === o.key
              ? "bg-white text-neutral-900 shadow-sm dark:bg-neutral-900 dark:text-neutral-100"
              : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// The page's own class says which theme is on, so the fixed sidebar and the
// drawer never disagree.
function ThemeToggle() {
  const toggle = () => applyTheme(document.documentElement.classList.contains("dark") ? "light" : "dark");
  return (
    <button
      onClick={toggle}
      aria-label="Alternar tema"
      title="Alternar tema"
      className="w-fit rounded-lg p-2 text-neutral-500 max-lg:p-3 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <g className="hidden dark:block">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </g>
        <path className="dark:hidden" d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      </svg>
    </button>
  );
}

// The whole menu: a fixed column from lg up, a drawer below it.
function Sidebar({ mode }: { mode: Module }) {
  // Re-render when the auth record changes (e.g. email edited in Config →
  // Usuário) so the sidebar shows the current email.
  const [, setAuthTick] = useState(0);
  useEffect(() => pb.authStore.onChange(() => setAuthTick((t) => t + 1)), []);

  // settings is a singleton and has no `created` field, so override the default
  // sort (-created would 400).
  const settings = useCollection<{ id: string; cnpj?: string }>("settings", {
    sort: "-updated",
  });
  const cnpj = settings.list.data?.[0]?.cnpj;
  return (
    <>
      <div className="px-1 pb-2 pt-1">
        <ModeSwitch mode={mode} />
      </div>
      <div className="px-2 pb-3 pt-1">
        <h1 className="text-lg font-semibold">{TITLES[mode]}</h1>
        {mode === "pj" && cnpj && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">{cnpj}</p>
        )}
        <p className="text-xs text-neutral-400 dark:text-neutral-500">
          {pb.authStore.record?.email}
        </p>
      </div>
      <div className="my-2 border-t border-neutral-200 dark:border-neutral-800" />
      <nav className="flex-1 space-y-1">
        {mode !== "pj" ? (
          (mode === "pf" ? navPF : navConfig).map((group, i) => (
            <div
              key={group.label ?? "geral"}
              role="group"
              aria-label={group.label}
              className={`space-y-1 pb-2 ${i ? "border-t border-neutral-200 pt-3 dark:border-neutral-800" : ""}`}
            >
              {group.label && (
                <p className="px-3 pb-1 text-xs font-medium text-neutral-400 dark:text-neutral-500">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => (
                <NavRow key={item.to} item={item} />
              ))}
            </div>
          ))
        ) : (
          <>
            {navMonthly.map((item) => (
              <NavRow key={item.to} item={item} />
            ))}
            <div className="my-2 border-t border-neutral-200 dark:border-neutral-800" />
            {navAnnual.map((item) => (
              <NavRow key={item.to} item={item} />
            ))}
          </>
        )}
      </nav>

      <div className="space-y-1 border-t border-neutral-200 pt-2 dark:border-neutral-800">
        <NavLink to="/config" className={linkClass}>
          Config
        </NavLink>
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              pb.authStore.clear();
              location.reload();
            }}
            className="rounded-lg px-3 py-2 text-left text-sm text-neutral-500 max-lg:py-2.5 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            Sair
          </button>
          <ThemeToggle />
        </div>
      </div>
    </>
  );
}

// The sidebar over the page, below lg. A native dialog: it holds the focus, gives
// it back to the menu button, and closes on Escape.
function Drawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Changes on every navigation, even to the page already on screen.
  const { key } = useLocation();
  const openedAt = useRef(key);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // Not the first button, which Safari outlines even after a tap.
    dialog.focus();
    // The fixed sidebar takes over once there is room for it.
    const wide = window.matchMedia("(width >= 64rem)");
    const close = () => dialog.close();
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  useEffect(() => {
    if (key !== openedAt.current) ref.current!.close();
  }, [key]);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-label="Menu"
      onClose={onClose}
      onClick={(e) => {
        // The backdrop belongs to the dialog itself.
        if (e.target === e.currentTarget) ref.current!.close();
      }}
      className="m-0 h-dvh max-h-none w-72 max-w-[85vw] overflow-y-auto overscroll-contain bg-white text-inherit outline-none backdrop:bg-black/40 dark:bg-neutral-900"
    >
      <div className="flex min-h-full flex-col p-4">{children}</div>
    </dialog>
  );
}

export default function Layout() {
  // The formatters read the number format preference directly, so a change
  // remounts the page (keyed below) to re-render every number at once. The
  // query cache, the sidebar and the CNPJ period survive it.
  const numberFormat = useNumberFormat();
  // Which module is on screen. Derived from the route; the side (never Config)
  // is remembered so a reload lands on it again.
  const { pathname } = useLocation();
  const mode = moduleOf(pathname);
  useEffect(() => {
    if (mode !== "config") saveMode(mode);
    document.title = TITLES[mode];
  }, [mode]);

  const [menu, setMenu] = useState(false);
  // Closing the drawer gives the focus back to the button, which Safari then
  // outlines even when it was tapped. Only the keyboard should see that.
  const [tapped, setTapped] = useState(false);
  const page = navAll.find((item) => item.to === pathname)?.label ?? TITLES[mode];
  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-neutral-200 bg-white px-2 lg:hidden dark:border-neutral-800 dark:bg-neutral-900">
        <button
          type="button"
          onClick={(e) => {
            setTapped(e.detail > 0); // 0 from the keyboard
            setMenu(true);
          }}
          onBlur={() => !menu && setTapped(false)}
          aria-label="Abrir menu"
          aria-haspopup="dialog"
          aria-expanded={menu}
          className={`rounded-lg p-2.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800 ${
            tapped ? "outline-none" : ""
          }`}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <span className="min-w-0 truncate font-medium">{page}</span>
      </header>
      {menu && (
        <Drawer onClose={() => setMenu(false)}>
          <Sidebar mode={mode} />
        </Drawer>
      )}
      <div className="flex">
        <aside className="sticky top-0 hidden h-screen w-56 flex-col border-r border-neutral-200 bg-white p-4 lg:flex dark:border-neutral-800 dark:bg-neutral-900">
          <Sidebar mode={mode} />
        </aside>

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet key={numberFormat} />
        </main>
      </div>
    </div>
  );
}

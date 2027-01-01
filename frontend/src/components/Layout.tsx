import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { applyTheme } from "../lib/theme";
import { MODULE_NAME, moduleOf, saveMode, savedMode, type Mode, type Module } from "../lib/mode";
import { num, pb } from "../lib/pb";
import { visitPage } from "../lib/picked";
import { PAGE_NAME, ROUTES, backTarget, cleanPath, lastPageOf } from "../lib/routes";
import { readCollapsed, saveCollapsed } from "../lib/sidebar";
import { CHECK_FAILED, PendingProvider, usePending } from "../lib/usePending";
import { useNumberFormat } from "../lib/useNumberFormat";
import { configGroups } from "../pages/Config";
import { CardIcon, type IconName } from "./cardIcons";
import { TopBarPlace } from "./topBar";

const { pj, pf } = ROUTES;

const item = (to: string, icon: IconName, more: Pick<NavItem, "creates" | "imports"> = {}): NavItem => ({
  to,
  label: PAGE_NAME[to],
  icon,
  ...more,
});

// Geral stands alone at the top; the other pages go in titled groups.
const navPJ: NavGroup[] = [
  { items: [item(pj.overview, "grid")] },
  {
    label: "Financeiro",
    items: [
      item(pj.remittances, "globe", { creates: true }),
      item(pj.imports, "file", { creates: true }),
      item(pj.expenses, "arrowOut", { creates: true }),
      item(pj.account, "bank", { imports: "extrato" }),
    ],
  },
  {
    label: "Resultados",
    items: [
      item(pj.profits, "pie", { creates: true }),
      item(pj.taxes, "percent"),
      item(pj.comparison, "bars"),
    ],
  },
];

// CPF: a separate app sharing the same DB (collections suffixed
// `_invest`).
const navInvestments: NavItem[] = [
  item(pf.investmentAccount, "wallet", { imports: "extrato" }),
  item(pf.fixedIncome, "trend", { creates: true }),
  item(pf.tesouro, "shield", { creates: true }),
  item(pf.fiis, "building", { creates: true }),
];
const navAccount: NavItem[] = [
  item(pf.account, "bank", { imports: "extrato" }),
  item(pf.card, "card", { imports: "fatura" }),
  item(pf.forecast, "calendar"),
];
const navPF: NavGroup[] = [
  { items: [item(pf.overview, "grid")] },
  { label: "Conta", items: navAccount },
  { label: "Investimentos", items: navInvestments },
];

// Config: a module of its own, belonging to neither side.
const navConfig: NavGroup[] = configGroups.map((g) => ({
  label: g.label,
  items: g.sections.map((s) => ({ to: `/config/${s.key}`, label: s.label, icon: s.icon })),
}));

const NAV: Record<Module, NavGroup[]> = { pj: navPJ, pf: navPF, config: navConfig };

const titleOf = (mode: Module) => `Earnport · ${MODULE_NAME[mode]}`;

// `creates`: opens the form of a new record; `imports`: what it takes a file of.
type NavItem = { to: string; label: string; icon: IconName; creates?: boolean; imports?: string };
type NavGroup = { label?: string; items: NavItem[] };

const PENDING = PAGE_NAME[pj.pending];
const BACK = "Voltar";

const navAll: NavItem[] = [
  ...Object.values(NAV).flatMap((groups) => groups.flatMap((g) => g.items)),
  ...(["pj", "pf"] as const).map((mode) => item(ROUTES[mode].pending, "checklist")),
];

export const pageName = (path: string) => navAll.find((item) => item.to === path)?.label;

// Collapsed, a row is its icon alone.
const rowClass = (collapsed: boolean) =>
  `flex items-center gap-2 rounded-lg py-2 text-sm font-medium max-lg:py-2.5 ${
    collapsed ? "relative min-h-9 justify-center" : "pl-2.5"
  }`;
const idleClass = "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800";
const linkClass = (isActive: boolean, collapsed: boolean) =>
  `${rowClass(collapsed)} ${
    isActive ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : idleClass
  }`;

// Icon and name of a row. Collapsed, the name is left to screen readers and to the
// tooltip of the row.
function RowLabel({ icon, label, collapsed }: { icon: IconName; label: string; collapsed: boolean }) {
  return (
    <>
      <CardIcon name={icon} className="" />
      <span className={collapsed ? "sr-only" : "min-w-0 flex-1"}>{label}</span>
    </>
  );
}

// How many items are pending, or "!" when that is not known.
// `corner`: over the icon of a collapsed row, where only two digits fit.
function PendingBadge({
  failed = false,
  count,
  corner = false,
  className = "",
}: {
  failed?: boolean;
  count: number;
  corner?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`shrink-0 rounded-full font-semibold tabular-nums ${
        corner ? "absolute -right-1 -top-1 min-w-4 px-1 text-center text-[10px]/4" : "px-1.5 text-xs/5"
      } ${
        failed
          ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400"
          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400"
      } ${className}`}
    >
      <span aria-hidden="true">{failed ? "!" : corner && count > 99 ? "99+" : num(count)}</span>
      <span className="sr-only">
        {failed ? CHECK_FAILED.toLowerCase() : `${num(count)} ${count === 1 ? "pendência" : "pendências"}`}
      </span>
    </span>
  );
}

// What is pending on both sides. Absent when there is nothing or it is still loading.
function PendingRow({ mode, collapsed }: { mode: Module; collapsed: boolean }) {
  const { status, total } = usePending();
  const failed = status === "failed";
  if (!failed && !total) return null;
  return (
    <>
      <NavLink
        to={ROUTES[mode === "config" ? savedMode() : mode].pending}
        title={collapsed ? PENDING : undefined}
        className={({ isActive }) => `${linkClass(isActive, collapsed)} ${collapsed ? "" : "pr-2"}`}
      >
        <RowLabel icon="checklist" label={PENDING} collapsed={collapsed} />
        <PendingBadge failed={failed} count={total} corner={collapsed} />
      </NavLink>
      <div className="my-2 border-t border-neutral-200 dark:border-neutral-800" />
    </>
  );
}

// The row of the page on screen carries, at its right edge, a faint "+" to create a record
// or the icon of the import buttons where records come from a file. It stands beside the
// count of what is pending. With a mouse there is no room for both, nor beside a long name:
// it then takes the place while the pointer is over the row (or the button has the keyboard
// focus). On a touch screen the other rows keep its place, so nothing moves with the
// selection. It is beside the link, not inside it, so the two targets stay separate.
// Collapsed, there is none.
function NavRow({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = pathname === item.to;
  const count = usePending().countOf(item.to);
  const place = (item.creates || item.imports) && !collapsed;
  const create = place && active;
  const createName = item.imports ? `Importar ${item.imports} em ${item.label}` : `Novo registro em ${item.label}`;
  const long = item.label.length > 20;
  const space = count
    ? `pr-2 ${place ? "max-lg:pr-12 pointer-coarse:pr-9" : ""}`
    : !place
      ? "pr-2"
      : !create
        ? "pr-8 max-lg:pr-12 lg:pointer-fine:pr-2"
        : `pr-8 max-lg:pr-12 lg:pointer-fine:[&>span]:truncate ${
            long
              ? "lg:pointer-fine:pr-2 lg:pointer-fine:group-hover:pr-8 lg:pointer-fine:group-has-[button:focus-visible]:pr-8"
              : ""
          }`;
  return (
    <div className="group relative">
      <NavLink
        to={item.to}
        end
        title={collapsed ? item.label : undefined}
        className={({ isActive }) => `${linkClass(isActive, collapsed)} ${collapsed ? "" : space}`}
      >
        <RowLabel icon={item.icon} label={item.label} collapsed={collapsed} />
        {count > 0 && (
          <PendingBadge
            count={count}
            corner={collapsed}
            className={
              create
                ? "lg:pointer-fine:group-hover:opacity-0 lg:pointer-fine:group-has-[button:focus-visible]:opacity-0"
                : ""
            }
          />
        )}
      </NavLink>
      {create && (
        <button
          onClick={() => navigate(`${item.to}?new=1`)}
          aria-label={createName}
          title={createName}
          className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-white opacity-30 transition hover:bg-white/20 hover:opacity-100 focus-visible:opacity-100 max-lg:right-0 max-lg:p-3.25 dark:text-neutral-900 dark:hover:bg-black/15 ${
            count || long
              ? "lg:pointer-fine:opacity-0 lg:pointer-fine:group-hover:opacity-30 lg:pointer-fine:hover:opacity-100 lg:pointer-fine:focus-visible:opacity-100"
              : ""
          }`}
        >
          {item.imports ? (
            <CardIcon name="fileUp" size={16} className="" />
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}

// CNPJ / CPF switch, at the top of the sidebar, collapsed or not. It just navigates: the mode is
// read back from the route (see lib/mode.ts). In Config neither is selected. A dot
// marks the side not on screen that has something pending. Collapsed, it is all that names
// the side, so the selected one stands out like the page in the menu.
function ModeSwitch({ mode, collapsed }: { mode: Module; collapsed: boolean }) {
  const navigate = useNavigate();
  const { sides } = usePending();
  const marked = (key: Mode) => mode !== key && sides.some((s) => s.side === key && s.items.length > 0);
  return (
    <div
      role="tablist"
      aria-label="Modalidade"
      aria-orientation={collapsed ? "vertical" : undefined}
      className={`flex gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800 ${collapsed ? "flex-col" : "min-w-0 flex-1"}`}
    >
      {(["pj", "pf"] as const).map((key) => (
        <button
          key={key}
          role="tab"
          aria-selected={mode === key}
          onClick={() => {
            saveMode(key);
            navigate(ROUTES[key].overview);
          }}
          className={`relative flex-1 whitespace-nowrap rounded-md py-1.5 text-xs font-medium transition-colors max-lg:py-2.5 max-lg:text-sm ${
            mode === key
              ? collapsed
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                : "bg-white text-neutral-900 shadow-sm dark:bg-neutral-900 dark:text-neutral-100"
              : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
          }`}
        >
          {MODULE_NAME[key]}
          {marked(key) && (
            <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-amber-500 max-lg:right-1.5 max-lg:top-1.5 max-lg:size-2">
              <span className="sr-only">com pendências</span>
            </span>
          )}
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
      className="flex justify-center rounded-lg p-2 text-neutral-500 max-lg:p-3 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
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

const Divider = () => <div className="my-2 border-t border-neutral-200 dark:border-neutral-800" />;

// The whole menu: a fixed column from lg up, which collapses to its icons, and a drawer
// below it. `toggle` is the button that closes the drawer or collapses the column, `back`
// where Voltar leads, which takes the place of Config while in it.
function Sidebar({
  mode,
  back,
  collapsed = false,
  toggle,
}: {
  mode: Module;
  back: string;
  collapsed?: boolean;
  toggle: ReactNode;
}) {
  const inConfig = mode === "config";
  // Re-render when the auth record changes (e.g. email edited in Config →
  // Usuário) so the sidebar shows the current email.
  const [, setAuthTick] = useState(0);
  useEffect(() => pb.authStore.onChange(() => setAuthTick((t) => t + 1)), []);

  return (
    <>
      <div className={`flex gap-1 ${collapsed ? "flex-col" : "items-center"}`}>
        {toggle}
        <ModeSwitch mode={mode} collapsed={collapsed} />
      </div>
      <div className={collapsed ? "sr-only" : "px-2 pb-1 pt-3"}>
        <h1 className="text-lg font-semibold">{titleOf(mode)}</h1>
        <p className="truncate text-xs text-neutral-400 dark:text-neutral-500">{pb.authStore.record?.email}</p>
      </div>
      <Divider />
      <nav className="flex-1 space-y-1">
        <PendingRow mode={mode} collapsed={collapsed} />
        {NAV[mode].map((group, i) => (
          <div
            key={group.label ?? "geral"}
            role="group"
            aria-label={group.label}
            className={`space-y-1 pb-2 ${
              i ? `border-t border-neutral-200 dark:border-neutral-800 ${collapsed ? "pt-2" : "pt-3"}` : ""
            }`}
          >
            {group.label && !collapsed && (
              <p className="px-2.5 pb-1 text-xs font-medium text-neutral-400 dark:text-neutral-500">{group.label}</p>
            )}
            {group.items.map((item) => (
              <NavRow key={item.to} item={item} collapsed={collapsed} />
            ))}
          </div>
        ))}
      </nav>

      <div className="mt-2 space-y-1 border-t border-neutral-200 pt-2 dark:border-neutral-800">
        {/* One link for both, so it keeps the focus. Never the page on screen. */}
        <Link
          to={inConfig ? back : "/config"}
          title={collapsed ? (inConfig ? BACK : MODULE_NAME.config) : undefined}
          className={linkClass(false, collapsed)}
        >
          <RowLabel icon={inConfig ? "arrowLeft" : "gear"} label={inConfig ? BACK : MODULE_NAME.config} collapsed={collapsed} />
        </Link>
        <div className={`flex gap-1 ${collapsed ? "flex-col" : "items-center justify-between"}`}>
          <button
            onClick={() => pb.authStore.clear()}
            title={collapsed ? "Sair" : undefined}
            className={`${rowClass(collapsed)} ${idleClass} ${collapsed ? "" : "pr-3 text-left"}`}
          >
            <RowLabel icon="exit" label="Sair" collapsed={collapsed} />
          </button>
          <ThemeToggle />
        </div>
      </div>
    </>
  );
}

// The sidebar over the page, below lg. A native dialog: it holds the focus, gives
// it back to the menu button, and closes on Escape, on the backdrop, on navigation and on
// its own button, which stands where the menu button was. Both keep clear of the rounded
// corner of a phone's screen: 14px from the left and 10px from the top, plus the safe area.
function Drawer({ mode, back, onClose }: { mode: Module; back: string; onClose: () => void }) {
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
      className="m-0 h-dvh max-h-none w-[calc(18rem+env(safe-area-inset-left))] max-w-[85vw] overflow-y-auto overscroll-contain bg-white text-inherit outline-none backdrop:bg-black/40 dark:bg-neutral-900"
    >
      <div className="flex min-h-full flex-col pb-3 pl-[calc(0.75rem+env(safe-area-inset-left))] pr-3 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <Sidebar
          mode={mode}
          back={back}
          toggle={
            <button
              type="button"
              onClick={() => ref.current!.close()}
              aria-label="Fechar menu"
              className={`ml-0.5 flex size-11 shrink-0 items-center justify-center rounded-lg ${idleClass}`}
            >
              <CardIcon name="arrowLeft" size={22} className="" />
            </button>
          }
        />
      </div>
    </dialog>
  );
}

// The same total in the top bar of a phone, a tap from the list. Not on the list itself.
// Beside the main button of a page it is its icon with the count on the corner, as in the
// collapsed sidebar.
function PendingChip({ mode }: { mode: Module }) {
  const { status, total } = usePending();
  const { pathname } = useLocation();
  const failed = status === "failed";
  const to = ROUTES[mode === "config" ? savedMode() : mode].pending;
  if ((!failed && !total) || pathname === to) return null;
  return (
    <Link
      to={to}
      data-pending
      className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg px-2 text-sm text-neutral-600 group-has-[[data-place]:empty]/bar:-mr-2 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
    >
      <span className="hidden items-center gap-1.5 group-has-[[data-place]:empty]/bar:flex">
        {/* On the narrowest phones Voltar needs the room: the icon stands for the name. */}
        {mode === "config" && <CardIcon name="checklist" className="min-[22rem]:hidden" />}
        <span className={mode === "config" ? "max-[22rem]:sr-only" : ""}>{PENDING}</span>
        <PendingBadge failed={failed} count={total} />
      </span>
      <span className="relative group-has-[[data-place]:empty]/bar:hidden">
        <CardIcon name="checklist" size={22} className="" />
        <span className="sr-only">{PENDING} </span>
        <PendingBadge failed={failed} count={total} corner className="-right-2.5! -top-2!" />
      </span>
    </Link>
  );
}

// The router takes "/PF/geral/" for "/pf/geral", so the address is put right first and
// everything below compares it as it is.
export default function Layout() {
  const { pathname, search, hash } = useLocation();
  const path = cleanPath(pathname);
  if (path !== pathname) return <Navigate to={{ pathname: path, search, hash }} replace />;
  return (
    <PendingProvider>
      <Shell />
    </PendingProvider>
  );
}

function Shell() {
  // The formatters read the number format preference directly, so a change
  // remounts the page (keyed below) to re-render every number at once. The
  // query cache, the sidebar and the CNPJ period survive it.
  const numberFormat = useNumberFormat();
  // Which module is on screen. Derived from the route; the side (never Config)
  // is remembered so a reload lands on it again.
  const { pathname, search, hash } = useLocation();
  const mode = moduleOf(pathname);
  useEffect(() => {
    if (mode !== "config") saveMode(mode);
  }, [mode]);
  // The page first: a narrow tab shows only the start.
  useEffect(() => {
    document.title = [pageName(pathname), MODULE_NAME[mode], "Earnport"].filter(Boolean).join(" · ");
  }, [mode, pathname]);
  // What Voltar goes back to, and with which period.
  const lastPage = useRef("");
  useEffect(() => {
    lastPage.current = lastPageOf(lastPage.current, { pathname, search, hash });
    if (mode !== "config") visitPage(pathname);
  }, [mode, pathname, search, hash]);
  const back = backTarget(lastPage.current, savedMode());

  const [collapsed, setCollapsed] = useState(readCollapsed);
  const collapse = () => {
    setCollapsed(!collapsed);
    saveCollapsed(!collapsed);
  };

  const [menu, setMenu] = useState(false);
  // Closing the drawer gives the focus back to the button, which Safari then
  // outlines even when it was tapped. Only the keyboard should see that.
  const [tapped, setTapped] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<HTMLElement | null>(null); // of the page's main button
  const page = pageName(pathname) ?? "Earnport";
  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      {/* On the right it ends where the page's content does. */}
      <header className="group/bar sticky top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-1 border-b border-neutral-200 bg-white pl-[calc(0.875rem+env(safe-area-inset-left))] pr-[calc(1rem+env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] sm:pr-[calc(1.5rem+env(safe-area-inset-right))] lg:hidden dark:border-neutral-800 dark:bg-neutral-900">
        <button
          ref={menuButton}
          type="button"
          onClick={(e) => {
            setTapped(e.detail > 0); // 0 from the keyboard
            // Safari does not focus a tapped button, and the drawer gives the focus
            // back to what had it.
            e.currentTarget.focus();
            setMenu(true);
          }}
          onBlur={() => !menu && setTapped(false)}
          aria-label="Abrir menu"
          aria-haspopup="dialog"
          aria-expanded={menu}
          className={`-mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800 ${
            tapped ? "outline-none" : ""
          }`}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        {/* Beside the menu button, which stays: the sections of Config are only in the menu. */}
        {mode === "config" && (
          <Link
            to={back}
            aria-label={BACK}
            onClick={(e) => {
              // It leaves the bar with Config, and the focus with it.
              setTapped(e.detail > 0);
              menuButton.current!.focus();
            }}
            className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <CardIcon name="arrowLeft" size={22} className="" />
          </Link>
        )}
        {/* The menu is closed: which side this is goes before the page's name. Where the two
            do not fit, the side wraps out of sight and the name keeps the line. */}
        <div className="flex h-6 min-w-0 flex-row-reverse flex-wrap items-center justify-end gap-x-1.5 overflow-hidden">
          <p className="max-w-full truncate font-medium leading-6">{page}</p>
          <p className="rounded bg-neutral-200 px-1.5 text-[11px]/4 font-semibold dark:bg-neutral-700">{MODULE_NAME[mode]}</p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <PendingChip mode={mode} />
          <div ref={setPlace} data-place className="empty:hidden" />
        </div>
      </header>
      {menu && <Drawer mode={mode} back={back} onClose={() => setMenu(false)} />}
      <div className="flex">
        <aside
          className={`sticky top-0 hidden h-screen shrink-0 flex-col overflow-y-auto border-r border-neutral-200 bg-white lg:flex dark:border-neutral-800 dark:bg-neutral-900 ${
            collapsed ? "w-16 p-2 [scrollbar-width:none]" : "w-56 p-3"
          }`}
        >
          <Sidebar
            mode={mode}
            back={back}
            collapsed={collapsed}
            toggle={
              <button
                type="button"
                onClick={collapse}
                aria-label="Menu lateral"
                aria-expanded={!collapsed}
                title={collapsed ? "Expandir menu" : "Recolher menu"}
                className={`flex h-9 shrink-0 items-center justify-center rounded-lg ${collapsed ? "" : "w-9"} ${idleClass}`}
              >
                <CardIcon name="panel" className="" />
              </button>
            }
          />
        </aside>

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <TopBarPlace value={place}>
            <Outlet key={numberFormat} />
          </TopBarPlace>
        </main>
      </div>
    </div>
  );
}

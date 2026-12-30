import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { niceTicks, spreadLabels, textWidth } from "../lib/labels";
import type { Client } from "../lib/types";
import { Card, CardTitle } from "./ui";

// Small SVG chart kit. No chart library: every chart is a plain <svg> drawn at the
// size its card has on screen (useBox), so a text of 11px is 11px in any card, themeable
// through the --viz-* custom properties defined in index.css (series hues are
// stepped per mode, not flipped).
//
// Conventions kept across all of them: thin marks (bars capped at 24px, 2px
// lines), hairline solid gridlines, a 2px surface gap between touching fills,
// a legend whenever there are two or more series (unless each line is named at
// its end), a hover/focus tooltip on
// every mark and a table view twin, so no value is reachable only by hovering.

export type Series = { key: string; label: string; color: string };
// `missing` says why a period has no value, which is not the same as zero.
export type Datum = { label: string; values: number[]; missing?: string };
// One of several lines. Muted ones are the context of the one that matters.
export type Line = Series & { muted?: boolean };
// A line may end before the axis does: null from there on.
export type LineDatum = { label: string; values: (number | null)[]; missing?: string };

// Series of the remittances per client (receivedByClient). Only the biggest
// clients get their own hue; the tail is a neutral "Outros" (never a generated 4th).
export const TOP_CLIENTS = 3;
export const clientSeries = (
  { top, hasOthers }: { top: string[]; hasOthers: boolean },
  clients: Client[] = [],
): Series[] => [
  ...top.map((id, i) => ({
    key: id,
    label: clients.find((c) => c.id === id)?.name ?? "Sem cliente",
    color: `var(--viz-s${i + 1})`,
  })),
  ...(hasOthers ? [{ key: "others", label: "Outros", color: "var(--viz-neutral)" }] : []),
];

// The proportions of a chart's box: `height` for every 720 of width, or 360 on a phone.
const WIDE = 720;
const NARROW = 360;
const NARROW_MAX_H = 220;
const FEW = 440; // a plot below this has less room for what goes beside the marks

// The box a chart is drawn in, in pixels, so nothing in it is ever scaled.
type Box = { ref: RefObject<HTMLDivElement | null>; W: number; height: number };
function useBox(): Box {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ W: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () =>
      setSize((old) =>
        old.W === el.clientWidth && old.height === el.clientHeight ? old : { W: el.clientWidth, height: el.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

const PAD = { top: 16, right: 16, bottom: 26 };
const GUTTER = 8; // between the text of the axis and the plot
const AXIS = 11; // px, and 12 for what names or measures a mark
const MARK = 12;
const BAR_MAX = 24; // never let a bar fill its band
const GAP = 2; // the surface gap between touching fills

type Tip = {
  x: number; // in pixels of the box
  y: number;
  title: string;
  rows: { label: string; color: string; value: string }[];
};

function Tooltip({ tip, W }: { tip: Tip | null; W: number }) {
  if (!tip) return null;
  // Below lg the tooltip shifts by that percent, of the box, so it never leaves the card.
  const left = Math.min(92, Math.max(8, (tip.x / W) * 100));
  return (
    <div
      className="pointer-events-none absolute z-10 w-max max-w-full -translate-y-[calc(100%+8px)] max-lg:translate-x-(--at) lg:-translate-x-1/2 rounded-lg bg-neutral-900 px-2.5 py-1.5 shadow-lg ring-1 ring-black/10 dark:bg-neutral-800 dark:ring-white/10"
      style={{ left: `${left}%`, top: tip.y, "--at": `-${left}%` } as CSSProperties}
    >
      <p className="mb-0.5 text-[11px] text-neutral-400">{tip.title}</p>
      {tip.rows.map((r) => (
        <p key={r.label} className="flex items-center gap-1.5 text-xs lg:whitespace-nowrap">
          <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: r.color }} />
          <span className="font-semibold text-white">{r.value}</span>
          <span className="text-neutral-400">{r.label}</span>
        </p>
      ))}
    </div>
  );
}

// Bar with a 4px rounded data-end and a square foot at the baseline.
function barPath(x: number, y: number, w: number, h: number, round: boolean) {
  if (h <= 0) return "";
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

const axisText = "fill-[var(--viz-muted)] text-[11px]";
const markText = "fill-[var(--viz-ink)] text-[12px]";

// Box of the svg and its tooltip. A mouse hides the tooltip by leaving; a finger
// always leaves when lifted, so there it stays until something else is touched.
function Plot({ onLeave, children }: { onLeave: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) leave.current();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return (
    <div ref={box} className="relative h-full" onPointerLeave={(e) => e.pointerType === "mouse" && onLeave()}>
      {children}
    </div>
  );
}

function Empty() {
  return (
    <div className="flex h-full items-center justify-center text-sm text-neutral-400 dark:text-neutral-500">
      Sem dados no período
    </div>
  );
}

// A short text beside each value, and the header of its column in the table.
type Note = { label: string; values: string[] };

// Header + legend + the table view every chart ships with (the tooltip
// enhances, it never gates a value).
function ChartFrame({
  title,
  subtitle,
  series,
  data,
  format,
  height,
  box,
  grow = false,
  className = "",
  legend = series.length > 1,
  rowLabel = "Período",
  note,
  controls,
  children,
}: {
  title: string;
  subtitle?: string;
  series: Series[];
  data: LineDatum[];
  format: (v: number) => string;
  height: number;
  box: Box;
  grow?: boolean;
  className?: string;
  legend?: boolean;
  rowLabel?: string; // header of the first column of the table
  note?: Note;
  controls?: ReactNode; // on the legend's row, in its place
  children: ReactNode;
}) {
  const [table, setTable] = useState(false);
  return (
    <Card className={`viz ${grow ? "flex h-full flex-col " : ""}p-4 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        {/* The note is there even when empty: every chart card is the same height. */}
        <CardTitle note={subtitle ?? "\u00A0"}>{title}</CardTitle>
        <button
          onClick={() => setTable((v) => !v)}
          className="shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-medium text-neutral-500 max-lg:-my-2 max-lg:-mr-2 max-lg:min-h-10 max-lg:px-3 max-lg:text-xs hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          {table ? "Gráfico" : "Tabela"}
        </button>
      </div>

      {/* Same here: the row is always there, filled only for 2+ series or controls. */}
      <div className="mt-2 flex min-h-4 flex-wrap gap-x-4 gap-y-1">
        {controls}
        {legend &&
          series.map((s) => (
            <span
              key={s.key}
              className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400"
            >
              <span className="h-2 w-2 rounded-[2px]" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
      </div>

      {/* The body is a fixed box, so switching to "Tabela" swaps what is inside
          it without changing the card height and knocking the grid row out of
          line. A longer table scrolls in place. The box has the proportions of
          `height`, or, when the chart stands alone in its cell (`grow`), whatever
          height the row gives it beyond that. */}
      <div ref={box.ref} className={`relative mt-2 ${grow ? "flex-1" : ""}`}>
        <div
          className="aspect-(--phone) sm:aspect-(--wide)"
          style={{ "--phone": `${NARROW} / ${Math.min(height, NARROW_MAX_H)}`, "--wide": `${WIDE} / ${height}` } as CSSProperties}
        />
        <div className="absolute inset-0">
        {table ? (
          <div className="h-full overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-neutral-400 dark:text-neutral-500">
                <tr>
                  <th className="py-1 font-medium">{rowLabel}</th>
                  {series.map((s) => (
                    <th key={s.key} className="whitespace-nowrap py-1 pl-3 text-right font-medium">
                      {s.label}
                    </th>
                  ))}
                  {note && <th className="whitespace-nowrap py-1 pl-3 text-right font-medium">{note.label}</th>}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {data.map((d, row) => (
                  <tr key={d.label} className="border-t border-neutral-100 dark:border-neutral-800">
                    <td className="py-1 text-neutral-600 dark:text-neutral-300">{d.label}</td>
                    {d.missing ? (
                      <td colSpan={series.length} className="py-1 pl-3 text-right text-neutral-500 dark:text-neutral-400">
                        {d.missing}
                      </td>
                    ) : (
                      d.values.map((v, i) => (
                        <td
                          key={series[i]?.key ?? i}
                          className="whitespace-nowrap py-1 pl-3 text-right text-neutral-900 dark:text-neutral-100"
                        >
                          {v === null ? "" : format(v)}
                        </td>
                      ))
                    )}
                    {note && (
                      <td className="whitespace-nowrap py-1 pl-3 text-right text-neutral-600 dark:text-neutral-300">{note.values[row]}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          box.W > 0 && children
        )}
        </div>
      </div>
    </Card>
  );
}

// Vertical columns, one group or one stack per period. `threshold` draws a
// reference rule (the R$50k marks this app lives around).
export function ColumnChart({
  title,
  subtitle,
  data,
  series,
  format,
  tick,
  stacked = false,
  threshold,
  directLabels = false,
  height: ratio = 210,
  grow = false,
  className,
}: {
  title: string;
  subtitle?: string;
  data: Datum[];
  series: Series[];
  format: (v: number) => string;
  tick: (v: number) => string;
  stacked?: boolean;
  threshold?: { value: number; label: string };
  // Writes each column's value above it and drops the axis it replaces.
  directLabels?: boolean;
  height?: number;
  grow?: boolean;
  className?: string;
}) {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useBox();
  const { W, height } = box;
  const padTop = directLabels ? 26 : PAD.top;
  const plotH = height - padTop - PAD.bottom;

  const totals = data.map((d) =>
    // A negative part has no height, so it must not lower the stack either.
    stacked ? d.values.reduce((s, v) => s + Math.max(v, 0), 0) : Math.max(...d.values, 0),
  );
  const peak = Math.max(...totals, threshold?.value ?? 0, 0);
  const ticks = directLabels ? [] : niceTicks(peak, plotH);
  const top = directLabels ? peak || 1 : ticks[ticks.length - 1];
  const y = (v: number) => padTop + plotH - (v / top) * plotH;

  // Without an axis there is no gutter to reserve.
  const axisLabels = [...ticks.map(tick), threshold?.label ?? ""];
  const padLeft = directLabels ? PAD.right : Math.max(...axisLabels.map((t) => textWidth(t, AXIS))) + GUTTER;
  const plotW = W - padLeft - PAD.right;
  // The label of the threshold takes the place of a tick it would touch.
  const besideThreshold = (t: number) => !!threshold?.label && Math.abs(y(t) - y(threshold.value)) < AXIS - 1;

  const band = plotW / Math.max(data.length, 1);
  // Skip labels when the widest one would touch its neighbour.
  const widest = Math.max(
    0,
    ...data.map((d, i) => Math.max(textWidth(d.label, AXIS), directLabels ? textWidth(tick(totals[i]), MARK) : 0)),
  );
  const labelEvery = Math.ceil((widest + 4) / band) || 1;
  const barW = Math.min(directLabels ? 36 : BAR_MAX, (band * 0.62) / (stacked ? 1 : series.length));
  const groupW = stacked ? barW : barW * series.length + GAP * (series.length - 1);

  const rowsFor = (d: Datum) =>
    d.missing
      ? [{ label: "", color: "var(--viz-neutral)", value: d.missing }]
      : series.map((s, i) => ({ label: s.label, color: s.color, value: format(d.values[i] ?? 0) }));

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      series={series}
      data={data}
      format={format}
      height={ratio}
      box={box}
      grow={grow}
      className={className}
    >
      {!data.length ? (
        <Empty />
      ) : (
        <Plot onLeave={() => setTip(null)}>
          <svg width={W} height={height} className="absolute inset-0" role="img">
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={padLeft}
                  x2={W - PAD.right}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--viz-grid)"
                  strokeWidth="1"
                />
                {!besideThreshold(t) && (
                  <text x={padLeft - GUTTER} y={y(t) + 4} textAnchor="end" className={axisText}>
                    {tick(t)}
                  </text>
                )}
              </g>
            ))}

            {threshold && threshold.value <= top && (
              <g>
                <line
                  x1={padLeft}
                  x2={W - PAD.right}
                  y1={y(threshold.value)}
                  y2={y(threshold.value)}
                  stroke="var(--viz-axis)"
                  strokeWidth="1.5"
                />
                {/* On the axis, where no column covers it. */}
                <text x={padLeft - GUTTER} y={y(threshold.value) + 4} textAnchor="end" className={axisText}>
                  {threshold.label}
                </text>
              </g>
            )}

            {data.map((d, di) => {
              const x0 = padLeft + band * di + (band - groupW) / 2;
              let acc = 0;
              return (
                <g key={d.label}>
                  {series.map((s, si) => {
                    const v = d.values[si] ?? 0;
                    if (stacked) {
                      const h = Math.max(0, (v / top) * plotH - GAP);
                      const yy = y(acc + v) + GAP;
                      acc += Math.max(v, 0);
                      const topMost = series.slice(si + 1).every((_, k) => !(d.values[si + 1 + k] > 0));
                      return v > 0 ? (
                        <path
                          key={s.key}
                          d={barPath(x0, yy, barW, h, topMost)}
                          fill={s.color}
                          tabIndex={0}
                          onFocus={() => setTip({ x: x0 + barW / 2, y: y(acc), title: d.label, rows: rowsFor(d) })}
                          onBlur={() => setTip(null)}
                          onPointerEnter={() =>
                            setTip({ x: x0 + barW / 2, y: y(acc), title: d.label, rows: rowsFor(d) })
                          }
                        />
                      ) : null;
                    }
                    const x = x0 + si * (barW + GAP);
                    const h = Math.max(0, (v / top) * plotH);
                    return (
                      <path
                        key={s.key}
                        d={barPath(x, y(v), barW, h, true)}
                        fill={s.color}
                        tabIndex={0}
                        onFocus={() => setTip({ x: x0 + groupW / 2, y: y(Math.max(...d.values)), title: d.label, rows: rowsFor(d) })}
                        onBlur={() => setTip(null)}
                        onPointerEnter={() =>
                          setTip({
                            x: x0 + groupW / 2,
                            y: y(Math.max(...d.values)),
                            title: d.label,
                            rows: rowsFor(d),
                          })
                        }
                      />
                    );
                  })}
                  {d.missing && (
                    <text
                      x={padLeft + band * di + band / 2}
                      y={padTop + plotH - 8}
                      textAnchor="middle"
                      className={axisText}
                      role="img"
                      aria-label={`${d.label}: ${d.missing}`}
                      tabIndex={0}
                      onFocus={() => setTip({ x: padLeft + band * di + band / 2, y: padTop + plotH - 24, title: d.label, rows: rowsFor(d) })}
                      onBlur={() => setTip(null)}
                    >
                      –
                    </text>
                  )}
                  {/* Hit area wider than the marks, so short columns are still hoverable. */}
                  <rect
                    x={padLeft + band * di}
                    y={padTop}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    onPointerEnter={() =>
                      setTip({
                        x: padLeft + band * di + band / 2,
                        y: y(totals[di]),
                        title: d.label,
                        rows: rowsFor(d),
                      })
                    }
                  />
                  {directLabels && di % labelEvery === 0 && (
                    <text
                      x={padLeft + band * di + band / 2}
                      y={y(totals[di]) - 6}
                      textAnchor="middle"
                      className={`pointer-events-none ${markText} tabular-nums`}
                    >
                      {tick(totals[di])}
                    </text>
                  )}
                  {di % labelEvery === 0 && (
                    <text
                      x={padLeft + band * di + band / 2}
                      y={height - 8}
                      textAnchor="middle"
                      className={axisText}
                    >
                      {d.label}
                    </text>
                  )}
                </g>
              );
            })}

            <line
              x1={padLeft}
              x2={W - PAD.right}
              y1={padTop + plotH}
              y2={padTop + plotH}
              stroke="var(--viz-axis)"
              strokeWidth="1"
            />
          </svg>
          <Tooltip tip={tip} W={W} />
        </Plot>
      )}
    </ChartFrame>
  );
}

// Horizontal bars for nominal categories: one hue for every bar (length is
// already the magnitude), value direct-labelled at the tip. `note` adds a short
// text after it, and the values beyond the first show only in the table, under
// the names in `columns`.
export function BarChart({
  title,
  subtitle,
  data,
  color,
  format,
  height: ratio = 210,
  grow = false,
  className,
  columns = ["Valor"],
  note,
  controls,
}: {
  title: string;
  subtitle?: string;
  data: Datum[];
  color: string;
  format: (v: number) => string;
  height?: number;
  grow?: boolean;
  className?: string;
  columns?: string[];
  note?: Note;
  controls?: ReactNode;
}) {
  const box = useBox();
  const { W, height } = box;
  const series: Series[] = columns.map((label) => ({ key: label, label, color }));
  // Rows share the same box as every other chart, so a short list spreads out
  // instead of making its card shorter than the one beside it.
  const rowH = Math.min(34, (height - 16) / Math.max(data.length, 1));
  const labelMax = W < FEW ? 17 : 22;
  const shown = data.map((d) => (d.label.length > labelMax ? `${d.label.slice(0, labelMax - 1)}…` : d.label));
  const labelW = Math.max(0, ...shown.map((l) => textWidth(l, MARK))) + GUTTER;
  const noteW = note ? Math.max(...note.values.map((v) => textWidth(v, AXIS))) + GUTTER : 0;
  const valueW = Math.max(0, ...data.map((d) => textWidth(format(d.values[0] ?? 0), MARK))) + GUTTER + noteW;
  const plotW = Math.max(W - labelW - valueW, 0);
  const peak = Math.max(...data.map((d) => d.values[0] ?? 0), 0) || 1;

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      series={series}
      data={data}
      format={format}
      height={ratio}
      box={box}
      grow={grow}
      className={className}
      legend={false}
      rowLabel="Categoria"
      note={note}
      controls={controls}
    >
      {!data.length ? (
        <Empty />
      ) : (
        <svg width={W} height={height} className="absolute inset-0" role="img">
          {data.map((d, i) => {
            const v = d.values[0] ?? 0;
            const w = (v / peak) * plotW;
            const y = 8 + i * rowH + (rowH - 22) / 2;
            return (
              <g key={d.label}>
                <text x={0} y={y + 15} className={markText}>
                  {shown[i]}
                </text>
                {/* Horizontal bar: rounded at the value end, square at the axis. */}
                {v > 0 && (
                  <path
                    d={`M${labelW},${y + 4} L${labelW + Math.max(w - 4, 0)},${y + 4} Q${labelW + Math.max(w, 4)},${y + 4} ${labelW + Math.max(w, 4)},${y + 8} L${labelW + Math.max(w, 4)},${y + 14} Q${labelW + Math.max(w, 4)},${y + 18} ${labelW + Math.max(w - 4, 0)},${y + 18} L${labelW},${y + 18} Z`}
                    fill={color}
                  />
                )}
                <text
                  x={W - noteW}
                  y={y + 15}
                  textAnchor="end"
                  className={`${markText} tabular-nums`}
                >
                  {format(v)}
                </text>
                {note && (
                  <text x={W} y={y + 15} textAnchor="end" className={`${axisText} tabular-nums`}>
                    {note.values[i]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </ChartFrame>
  );
}

// Trend: 2px line over a 10% wash, crosshair snapping to the nearest point
// (readers aim at a date, never at the line itself). Given `lines` instead of a
// color and a label, one line per entry, each named at its end, from zero and
// with no wash.
export function LineChart({
  title,
  subtitle,
  data,
  color = "",
  label = "",
  lines,
  format,
  tick,
  height: ratio = 210,
  grow = false,
  reference,
  className,
}: {
  title: string;
  subtitle?: string;
  data: LineDatum[];
  color?: string;
  label?: string;
  lines?: Line[];
  format: (v: number) => string;
  tick: (v: number) => string;
  height?: number;
  grow?: boolean;
  // A rule across the plot (the current market quote, next to the effective
  // rates the imports actually converted at). Unlabelled inside the plot: the
  // subtitle says what it is.
  reference?: { value: number };
  className?: string;
}) {
  const box = useBox();
  const { W, height } = box;
  const [hover, setHover] = useState<number | null>(null);
  const series: Line[] = lines ?? [{ key: "v", label, color }];
  const plotH = height - PAD.top - PAD.bottom;
  const values = data.flatMap((d) => d.values.map((v) => v ?? 0));
  const max = Math.max(...values, reference?.value ?? 0);
  const min = Math.min(...values, reference?.value ?? max, max);
  // A rate never starts at zero: frame the actual range with a little air.
  // A flat line gets air too: equal ticks would share a React key.
  const spread = max - min;
  const below = min - (spread ? spread * 0.25 : Math.abs(min) * 0.02);
  // No negative axis for values that never go below zero.
  const round = lines ? niceTicks(max, plotH) : null;
  const lo = round ? 0 : min >= 0 ? Math.max(0, below) : below;
  const hi = round ? round[round.length - 1] : max + (spread ? spread * 0.15 : Math.abs(max) * 0.02 || 1);
  const ticks = round ?? [lo, (lo + hi) / 2, hi];
  const pad = {
    ...PAD,
    left: Math.max(...ticks.map((t) => textWidth(tick(t), AXIS))) + GUTTER,
    right: lines
      ? Math.max(0, ...series.map((s) => textWidth(s.label, MARK))) + 12
      : Math.max(PAD.right, textWidth(data.at(-1)?.label ?? "", AXIS) / 2),
  };
  const plotW = W - pad.left - pad.right;
  const x = (i: number) => pad.left + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
  const y = (v: number) => pad.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;

  const marks = series.map((s, si) => {
    const points = data.flatMap((d, i) => {
      const v = d.values[si] ?? null;
      return v === null ? [] : [{ i, v }];
    });
    return { ...s, points, path: points.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v)}`).join(" ") };
  });
  // The one that matters is drawn last, over the muted ones.
  const drawn = [...marks.filter((m) => m.muted), ...marks.filter((m) => !m.muted)].filter((m) => m.points.length);
  const area = `${marks[0]?.path} L${x(data.length - 1)},${pad.top + plotH} L${x(0)},${pad.top + plotH} Z`;
  // The lines that reach the end are named in the margin, where the names never
  // touch; one that stops before is named over its last point.
  const ends = drawn.map((m) => ({ ...m, last: m.points[m.points.length - 1] }));
  const inMargin = ends.filter((m) => m.last.i === data.length - 1);
  const marginY = spreadLabels(inMargin.map((m) => y(m.last.v)), 13, pad.top, pad.top + plotH - 4);
  // The values under the pointer, of the lines that reach it.
  const hovered = hover === null ? [] : marks.flatMap((m) => {
    const p = m.points.find((q) => q.i === hover);
    return p ? [{ ...m, v: p.v }] : [];
  });
  // The value of the last point goes over it, clear of the line that leads to it.
  const endFrom = W - pad.right - textWidth(format(values.at(-1) ?? 0), MARK);
  const endY = Math.max(12, Math.min(...values.filter((_, i) => x(i + 1) > endFrom).map(y)) - 10);
  // Thin the x labels so they never collide.
  const every = Math.ceil((data.length * (Math.max(0, ...data.map((d) => textWidth(d.label, AXIS))) + 12)) / plotW) || 1;

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      series={series}
      data={data}
      format={format}
      height={ratio}
      box={box}
      grow={grow}
      className={className}
      legend={false}
    >
      {!data.length ? (
        <Empty />
      ) : (
        <Plot onLeave={() => setHover(null)}>
          <svg width={W} height={height} className="absolute inset-0" role="img">
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={pad.left}
                  x2={W - pad.right}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--viz-grid)"
                  strokeWidth="1"
                />
                <text x={pad.left - GUTTER} y={y(t) + 4} textAnchor="end" className={axisText}>
                  {tick(t)}
                </text>
              </g>
            ))}

            {!lines && <path d={area} fill={color} opacity="0.1" />}
            {drawn.map((m) => (
              <path
                key={m.key}
                d={m.path}
                fill="none"
                stroke={m.color}
                strokeWidth={m.muted ? 1.5 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}

            {reference && (
              <line
                x1={pad.left}
                x2={W - pad.right}
                y1={y(reference.value)}
                y2={y(reference.value)}
                stroke="var(--viz-axis)"
                strokeWidth="1.5"
              />
            )}

            {/* The latest rate is the one that matters, so it is the only
                point labelled directly. */}
            {ends.filter((m) => !m.muted).map((m) => (
              <circle
                key={m.key}
                cx={x(m.last.i)}
                cy={y(m.last.v)}
                r="4"
                fill={m.color}
                stroke="var(--viz-surface)"
                strokeWidth="2"
              />
            ))}
            {!lines && (
              <text
                x={W - pad.right}
                y={endY}
                textAnchor="end"
                className={`${markText} font-semibold`}
              >
                {format(values[values.length - 1])}
              </text>
            )}
            {lines && ends.map((m) => {
              const margin = inMargin.indexOf(m);
              return (
                <text
                  key={m.key}
                  x={margin < 0 ? x(m.last.i) : W - pad.right + 8}
                  y={margin < 0 ? y(m.last.v) - 9 : marginY[margin] + 4}
                  textAnchor={margin < 0 ? "middle" : "start"}
                  // Outlined in the surface, so a line behind it does not cross it out.
                  stroke="var(--viz-surface)"
                  strokeWidth="3"
                  paintOrder="stroke"
                  className={`text-[12px] ${m.muted ? "fill-[var(--viz-muted)]" : "fill-[var(--viz-ink)] font-semibold"}`}
                >
                  {m.label}
                </text>
              );
            })}

            {hover !== null && (
              <g>
                <line
                  x1={x(hover)}
                  x2={x(hover)}
                  y1={pad.top}
                  y2={pad.top + plotH}
                  stroke="var(--viz-axis)"
                  strokeWidth="1"
                />
                {hovered.map((m) => (
                  <circle
                    key={m.key}
                    cx={x(hover)}
                    cy={y(m.v)}
                    r={m.muted ? 4 : 5}
                    fill={m.color}
                    stroke="var(--viz-surface)"
                    strokeWidth="2"
                  />
                ))}
              </g>
            )}

            {data.map((d, i) =>
              i % every === 0 ? (
                <text key={d.label} x={x(i)} y={height - 8} textAnchor="middle" className={axisText}>
                  {d.label}
                </text>
              ) : null,
            )}

            {/* Nearest-point layer: the pointer only has to be closest. */}
            {data.map((d, i) => {
              const w = plotW / data.length;
              return (
                <rect
                  key={`${d.label}-hit`}
                  x={x(i) - w / 2}
                  y={pad.top}
                  width={w}
                  height={plotH}
                  fill="transparent"
                  className="max-lg:outline-none"
                  tabIndex={0}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onPointerEnter={() => setHover(i)}
                />
              );
            })}

            <line
              x1={pad.left}
              x2={W - pad.right}
              y1={pad.top + plotH}
              y2={pad.top + plotH}
              stroke="var(--viz-axis)"
              strokeWidth="1"
            />
          </svg>
          <Tooltip
            tip={
              hover === null || !hovered.length // no line reaches this month
                ? null
                : {
                    x: x(hover),
                    y: Math.min(...hovered.map((m) => y(m.v))),
                    title: data[hover].label,
                    rows: hovered.map((m) => ({ label: m.label, color: m.color, value: format(m.v) })),
                  }
            }
            W={W}
          />
        </Plot>
      )}
    </ChartFrame>
  );
}

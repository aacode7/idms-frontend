"use client";

import { useState, type MouseEvent, type ReactNode } from "react";

/* Chart building blocks for the FRS 4.1 dashboard. Colours are the
   validated default categorical slots and the fixed status palette (see
   app/insights.css); text always uses the text inks, never a series colour. */

export const SERIES = {
  blue: "var(--viz-1)",
  orange: "var(--viz-2)",
  aqua: "var(--viz-3)",
} as const;

export const STATUS = {
  good: "var(--viz-good)",
  warning: "var(--viz-warning)",
  serious: "var(--viz-serious)",
  critical: "var(--viz-critical)",
  neutral: "var(--viz-neutral)",
} as const;

const formatNumber = (value: number) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value);

/* ---------- Tooltip ---------- */

type Tip = { x: number; y: number; title: string; lines: string[] } | null;

function useTooltip() {
  const [tip, setTip] = useState<Tip>(null);
  const show =
    (title: string, lines: string[]) =>
    (event: MouseEvent<HTMLElement | SVGElement>) => {
      const host = (event.currentTarget as Element).closest(".viz-host");
      if (!host) return;
      const box = host.getBoundingClientRect();
      setTip({
        x: event.clientX - box.left,
        y: event.clientY - box.top,
        title,
        lines,
      });
    };
  const hide = () => setTip(null);
  const node = tip ? (
    <div
      className="viz-tooltip"
      role="tooltip"
      style={{ left: tip.x, top: tip.y }}
    >
      <strong>{tip.title}</strong>
      {tip.lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>
  ) : null;
  return { show, hide, node };
}

/* ---------- Stat tiles ---------- */

export type Stat = {
  label: string;
  value: number;
  href: string;
  tone?: "default" | "warning" | "critical";
};

/** Headline counts. Each tile opens the matching document list. */
export function StatTiles({ stats }: { stats: Stat[] }) {
  return (
    <div className="viz-stats">
      {stats.map((stat) => (
        <a
          key={stat.label}
          className={`viz-stat viz-stat-${stat.tone ?? "default"}`}
          href={stat.href}
        >
          <span className="viz-stat-label">{stat.label}</span>
          <span className="viz-stat-value">{formatNumber(stat.value)}</span>
        </a>
      ))}
    </div>
  );
}

/* ---------- Segmented bar: one whole split into parts ---------- */

export type Part = {
  key: string;
  label: string;
  value: number;
  color: string;
  href: string;
  /** Set when colour alone would carry a state (status palette). */
  icon?: ReactNode;
};

/** A tall segmented bar with shares printed inside and a legend that names
 * every part and its count. Parts at zero draw nothing but stay in the legend. */
export function SegmentedBar({ parts, unit }: { parts: Part[]; unit: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const { show, hide, node } = useTooltip();
  const share = (value: number) =>
    total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="viz-host">
      <div
        className="viz-segbar"
        role="img"
        aria-label={parts
          .map((part) => `${part.label} ${part.value} (${share(part.value)}%)`)
          .join(", ")}
      >
        {total === 0 ? (
          <span className="viz-segbar-empty" />
        ) : (
          parts
            .filter((part) => part.value > 0)
            .map((part) => {
              const pct = share(part.value);
              return (
                <a
                  key={part.key}
                  href={part.href}
                  className="viz-seg"
                  style={{ flexGrow: part.value, background: part.color }}
                  onMouseMove={show(part.label, [
                    `${part.value} ${unit}`,
                    `${pct}% of ${total}`,
                  ])}
                  onMouseLeave={hide}
                  aria-label={`${part.label}: ${part.value} ${unit}, ${pct}%`}
                >
                  {(part.value / total) * 100 >= 12 ? `${pct}%` : ""}
                </a>
              );
            })
        )}
      </div>
      <ul className="viz-legend">
        {parts.map((part) => (
          <li key={part.key}>
            <a href={part.href}>
              <span
                className="viz-swatch"
                style={{ background: part.color }}
                aria-hidden="true"
              />
              {part.icon}
              <span className="viz-legend-label">{part.label}</span>
              <span className="viz-legend-value">{part.value}</span>
              <span className="viz-legend-share">{share(part.value)}%</span>
            </a>
          </li>
        ))}
      </ul>
      {node}
    </div>
  );
}

/* ---------- Horizontal bars: one series, ranked or ordered ---------- */

export type BarRow = {
  key: string;
  label: string;
  value: number | null;
  href?: string;
  /** Text shown at the bar end, e.g. "3.5 days". Defaults to the value. */
  display?: string;
  detail?: string;
};

export function BarList({
  rows,
  color = SERIES.blue,
  empty,
}: {
  rows: BarRow[];
  color?: string;
  empty: string;
}) {
  const { show, hide, node } = useTooltip();
  const max = Math.max(0, ...rows.map((row) => row.value ?? 0));
  if (!rows.length || max === 0) return <p className="viz-empty">{empty}</p>;
  return (
    <div className="viz-host">
      <ul className="viz-bars">
        {rows.map((row) => {
          const width = row.value ? Math.max(2, (row.value / max) * 100) : 0;
          const text =
            row.display ?? (row.value == null ? "—" : formatNumber(row.value));
          const body = (
            <>
              <span className="viz-bar-label">{row.label}</span>
              <span className="viz-bar-track">
                <span
                  className="viz-bar-fill"
                  style={{ width: `${width}%`, background: color }}
                />
              </span>
              <span className="viz-bar-value">{text}</span>
            </>
          );
          const tip = show(row.label, [
            text,
            ...(row.detail ? [row.detail] : []),
          ]);
          return (
            <li key={row.key} onMouseMove={tip} onMouseLeave={hide}>
              {row.href ? <a href={row.href}>{body}</a> : <div>{body}</div>}
            </li>
          );
        })}
      </ul>
      {node}
    </div>
  );
}

/* ---------- Weekly columns: two series side by side ---------- */

export type WeekPoint = { week: string; approved: number; rejected: number };

const weekLabel = (week: string) =>
  new Date(`${week}T00:00:00`).toLocaleDateString("en", {
    day: "numeric",
    month: "short",
  });

/** Approved and rejected per week on one shared count axis. */
export function WeekColumns({ data }: { data: WeekPoint[] }) {
  const { show, hide, node } = useTooltip();
  const max = Math.max(
    1,
    ...data.flatMap((point) => [point.approved, point.rejected]),
  );
  const top = Math.max(2, Math.ceil(max / 2) * 2);
  const width = 560;
  const height = 200;
  const pad = { left: 28, right: 8, top: 12, bottom: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const band = plotW / data.length;
  const bar = Math.min(16, (band - 14) / 2);
  const y = (value: number) => pad.top + plotH - (value / top) * plotH;
  const ticks = [0, top / 2, top];
  // 4px rounded data end, square at the baseline.
  const column = (x: number, value: number) => {
    if (value <= 0) return "";
    const yTop = y(value);
    const base = pad.top + plotH;
    const r = Math.min(4, bar / 2, base - yTop);
    return `M${x},${base}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + bar - r}Q${x + bar},${yTop} ${x + bar},${yTop + r}V${base}Z`;
  };
  return (
    <div className="viz-host">
      <ul className="viz-legend viz-legend-inline">
        <li>
          <span className="viz-swatch" style={{ background: SERIES.blue }} />
          Approved
        </li>
        <li>
          <span className="viz-swatch" style={{ background: SERIES.orange }} />
          Rejected
        </li>
      </ul>
      <svg
        className="viz-columns"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={data
          .map(
            (point) =>
              `Week of ${weekLabel(point.week)}: ${point.approved} approved, ${point.rejected} rejected`,
          )
          .join("; ")}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y(tick)}
              y2={y(tick)}
              className={tick === 0 ? "viz-baseline" : "viz-grid"}
            />
            <text
              x={pad.left - 8}
              y={y(tick) + 4}
              className="viz-axis"
              textAnchor="end"
            >
              {tick}
            </text>
          </g>
        ))}
        {data.map((point, index) => {
          const x0 = pad.left + index * band + (band - (bar * 2 + 2)) / 2;
          const tip = show(`Week of ${weekLabel(point.week)}`, [
            `${point.approved} approved`,
            `${point.rejected} rejected`,
          ]);
          return (
            <g key={point.week} onMouseMove={tip} onMouseLeave={hide}>
              <rect
                x={pad.left + index * band}
                y={pad.top}
                width={band}
                height={plotH}
                className="viz-hit"
              />
              <path d={column(x0, point.approved)} fill={SERIES.blue} />
              <path
                d={column(x0 + bar + 2, point.rejected)}
                fill={SERIES.orange}
              />
              <text
                x={pad.left + index * band + band / 2}
                y={height - 8}
                className="viz-axis"
                textAnchor="middle"
              >
                {weekLabel(point.week)}
              </text>
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}

/* ---------- Table view: the accessible twin of every chart ---------- */

export function DataTableView({
  columns,
  rows,
}: {
  columns: string[];
  rows: (string | number)[][];
}) {
  return (
    <table className="viz-table">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, cellIndex) => (
              <td key={cellIndex}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

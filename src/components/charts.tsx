"use client";
import { useState } from "react";
import { cx } from "./ui";

/**
 * Single-series vertical bar chart (time series of magnitude).
 * One hue (teal-600) → no legend needed; the card title names the series.
 * 4px rounded data-end anchored to baseline, 2px gap between bars, hover tooltip per bar.
 */
export function BarChart({
  data,
  format = (v) => v.toLocaleString("th-TH"),
  height = 180,
  highlightLast = false,
}: {
  data: { label: string; sub?: string; value: number }[];
  format?: (v: number) => string;
  height?: number;
  highlightLast?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const ticks = [0, 0.5, 1].map((t) => t * max);
  const showEvery = Math.ceil(data.length / 10);
  return (
    <div className="flex gap-2">
      <div className="flex flex-col justify-between pb-6 text-right text-[11px] tabular-nums text-slate-400" style={{ height }}>
        {[...ticks].reverse().map((t) => (
          <span key={t} className="-translate-y-1/2 leading-none first:translate-y-0 last:translate-y-0">
            {format(t)}
          </span>
        ))}
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: height - 24 }}>
          {ticks.map((t) => (
            <div key={t} className="border-t border-dashed border-slate-200 first:border-slate-100 last:border-solid last:border-slate-300" />
          ))}
        </div>
        <div className="relative flex items-end gap-[2px]" style={{ height: height - 24 }}>
          {data.map((d, i) => {
            const h = (d.value / max) * 100;
            const isLast = highlightLast && i === data.length - 1;
            return (
              <div
                key={i}
                className="group relative flex h-full flex-1 items-end"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <div
                  className={cx(
                    "w-full rounded-t-[4px] transition-colors",
                    isLast ? "bg-amber-500" : "bg-teal-600",
                    hover !== null && hover !== i && "opacity-60",
                  )}
                  style={{ height: `${Math.max(h, d.value > 0 ? 1.5 : 0)}%` }}
                />
                {hover === i && (
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg">
                    <p className="text-slate-300">{d.sub ?? d.label}</p>
                    <p className="font-semibold tabular-nums">{format(d.value)}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 flex gap-[2px] text-[11px] text-slate-500">
          {data.map((d, i) => (
            <span key={i} className="flex-1 truncate text-center">
              {i % showEvery === 0 || i === data.length - 1 ? d.label : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Horizontal magnitude bars (single hue), value + share direct-labeled in text ink. */
export function HBars({ data, format = (v) => v.toLocaleString("th-TH") }: { data: { label: string; value: number }[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li key={d.label} className="group" title={`${d.label}: ${format(d.value)}`}>
          <div className="mb-1 flex justify-between gap-2 text-sm">
            <span className="truncate text-slate-700">{d.label}</span>
            <span className="shrink-0 tabular-nums text-slate-900">
              {format(d.value)} <span className="text-xs text-slate-500">({Math.round((d.value / total) * 100)}%)</span>
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-full bg-teal-600 transition-colors group-hover:bg-teal-700" style={{ width: `${(d.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

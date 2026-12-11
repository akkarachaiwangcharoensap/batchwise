"use client";
import { ToggleButton } from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useId, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { displayedPrice, type PriceBasis } from "@/lib/benchmark-display";
import { referenceMonth } from "@/lib/reference-geography";
import {
  calendarYear,
  MONTH_LABELS,
  trendYears,
  type TrendObservation,
} from "@/lib/price-trend";
export default function ReferenceTrend({
  history,
  basis,
  flyerPrice,
  year: controlledYear,
  onYearChange,
  publishedThrough,
  pinnedMonth,
}: {
  history: TrendObservation[];
  basis: PriceBasis;
  flyerPrice: number | null;
  year?: number | null;
  onYearChange?: (year: number) => void;
  publishedThrough?: string | null;
  pinnedMonth?: string | null;
}) {
  const helpId = useId();
  const years = trendYears(history);
  const [chosenYear, setYear] = useState<number | null>(null);
  const requestedYear = controlledYear ?? chosenYear;
  const year =
    requestedYear != null && years.includes(requestedYear)
      ? requestedYear
      : years[0];
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  if (year == null)
    return (
      <div className="trend-empty">
        <h3>Monthly price history</h3>
        <p>
          No monthly reference data is available for this series and region.
        </p>
      </div>
    );
  const points = calendarYear(history, year, publishedThrough);
  const hasSourceValues = history.some((p) => "sourceValue" in p);
  const values = points.flatMap((p) => (p.value == null ? [] : [p.value]));
  const lastObservedIndex = points.reduce(
    (last, point, index) =>
      history.some((observation) => observation.month === point.month)
        ? index
        : last,
    0,
  );
  const latestIndex = points.reduce(
    (last, p, index) => (p.value != null ? index : last),
    lastObservedIndex,
  );
  const referenceIndex = points.findIndex(
    (point) => point.month === pinnedMonth,
  );
  const active =
    selectedMonth ?? (referenceIndex >= 0 ? referenceIndex : latestIndex);
  const current = points[active];
  const plottedValues = [
    ...values,
    ...(flyerPrice != null ? [flyerPrice] : []),
  ];
  const min = Math.min(...(plottedValues.length ? plottedValues : [0])) * 0.9;
  const max = Math.max(...(plottedValues.length ? plottedValues : [1])) * 1.1;
  const chartData = points.map((point, index) => ({
    index,
    price: point.value == null ? null : point.value * basis.factor,
  }));
  function inspect(state: {
    activeLabel?: string | number;
    activeTooltipIndex?: string | number | null;
  }) {
    const label = state.activeLabel ?? state.activeTooltipIndex;
    if (label == null) return;
    const index = Number(label);
    if (Number.isInteger(index) && index >= 0 && index < 12)
      setSelectedMonth(index);
  }
  const difference =
    current.value != null && flyerPrice != null
      ? flyerPrice - current.value
      : null;
  const percent =
    difference != null && current.value
      ? (difference / current.value) * 100
      : null;
  return (
    <div className="reference-trend">
      <div className="trend-heading">
        <div>
          <h3>Monthly price history</h3>
          <p>
            January–December {year} · {values.length} published month
            {values.length === 1 ? "" : "s"}
          </p>
        </div>
        <label className="trend-year">
          Year
          <select
            className="select"
            aria-label="Trend year"
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              onYearChange?.(Number(e.target.value));
              setSelectedMonth(null);
            }}
          >
            {years.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      <p id={helpId} className="fineprint">
        Hover or tap the chart to see a price. Use ← →, Home or End when the
        chart is focused. Gaps mean data is unavailable.
      </p>
      <div
        className="interactive-trend"
        role="group"
        aria-label="Interactive monthly price chart"
        aria-describedby={helpId}
        tabIndex={0}
        onKeyDown={(e) => {
          let next: number;
          if (e.key === "ArrowLeft") next = Math.max(0, active - 1);
          else if (e.key === "ArrowRight") next = Math.min(11, active + 1);
          else if (e.key === "Home") next = 0;
          else if (e.key === "End") next = 11;
          else return;
          e.preventDefault();
          setSelectedMonth(next);
        }}
      >
        <div className="h-64 w-full min-w-0 sm:h-72">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart
              data={chartData}
              margin={{ top: 16, right: 16, bottom: 8, left: 0 }}
              accessibilityLayer={false}
              role="img"
              aria-label={`Statistics Canada monthly average trend for ${year}${flyerPrice == null ? "." : "; this flyer's price is a dashed reference line."}`}
              onMouseMove={inspect}
              onClick={inspect}
              onTouchStart={inspect}
              onTouchMove={inspect}
            >
              <CartesianGrid
                vertical={false}
                stroke="#e2e8ee"
                strokeDasharray="3 3"
              />
              <XAxis
                dataKey="index"
                type="number"
                domain={[0, 11]}
                ticks={points.map((_, index) => index)}
                interval={0}
                tickFormatter={(index: number) =>
                  [0, 2, 4, 6, 8, 11].includes(index) ? MONTH_LABELS[index] : ""
                }
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#596b75", fontSize: 11 }}
                tickMargin={12}
              />
              <YAxis
                domain={[min * basis.factor, max * basis.factor]}
                ticks={[min, (min + max) / 2, max].map((v) => v * basis.factor)}
                tickFormatter={(value: number) => `$${value.toFixed(2)}`}
                width={62}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#596b75", fontSize: 11 }}
              />
              <Tooltip
                isAnimationActive={false}
                filterNull={false}
                cursor={false}
                content={({ active: visible, label }) => {
                  const point = label == null ? null : points[Number(label)];
                  return visible && point ? (
                    <div className="chart-tooltip">
                      <strong className="mb-1 block">
                        {referenceMonth(point.month)}
                      </strong>
                      {point.value == null
                        ? point.missingReason
                        : displayedPrice(point.value, basis)}
                    </div>
                  ) : null;
                }}
              />
              {flyerPrice != null ? (
                <ReferenceLine
                  y={flyerPrice * basis.factor}
                  stroke="var(--color-accent)"
                  strokeDasharray="6 4"
                  strokeWidth={2}
                />
              ) : null}
              <ReferenceLine
                x={active}
                stroke="#82959e"
                strokeDasharray="3 4"
              />
              <Line
                type="linear"
                dataKey="price"
                name="StatCan average"
                stroke="var(--color-blueberry)"
                strokeWidth={2.5}
                connectNulls={false}
                dot={{ r: 3, fill: "var(--color-blueberry)", strokeWidth: 0 }}
                activeDot={{ r: 5, stroke: "white", strokeWidth: 2 }}
                isAnimationActive={false}
              />
              {current.value != null ? (
                <ReferenceDot
                  x={active}
                  y={current.value * basis.factor}
                  r={5}
                  fill="var(--color-blueberry)"
                  stroke="white"
                  strokeWidth={2}
                />
              ) : null}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="trend-months" role="group" aria-label="Inspect month">
        {points.map((p, index) => (
          <ToggleButton
            type="button"
            key={p.month}
            aria-label={referenceMonth(p.month)}
            aria-pressed={active === index}
            onClick={() => setSelectedMonth(index)}
          >
            {MONTH_LABELS[index]}
          </ToggleButton>
        ))}
      </div>
      <div
        className="trend-readout"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <strong>{referenceMonth(current.month)}</strong>
        <span>
          StatCan average:{" "}
          {current.value == null
            ? current.missingReason
            : displayedPrice(current.value, basis)}
        </span>
        {current.flags ? <span>Source flag: {current.flags}</span> : null}
        {flyerPrice != null ? (
          <span>This flyer: {displayedPrice(flyerPrice, basis)}</span>
        ) : null}
        {difference != null && percent != null ? (
          <span>
            Difference: {displayedPrice(Math.abs(difference), basis)} ·{" "}
            {Math.abs(percent).toFixed(1)}%{" "}
            {difference < 0 ? "below" : difference > 0 ? "above" : "equal to"}{" "}
            this month’s reference.
          </span>
        ) : null}
      </div>
      <p className="trend-legend">
        <span className="inline-flex items-center gap-2">
          <i className="h-0.5 w-5 bg-blueberry" aria-hidden="true" />
          StatCan monthly average
        </span>
        {flyerPrice != null ? (
          <span className="inline-flex items-center gap-2">
            <i
              className="w-5 border-t-2 border-dashed border-accent"
              aria-hidden="true"
            />
            This flyer’s price
          </span>
        ) : null}
        <span>{basis.label}</span>
      </p>
      <details className="quiet-details">
        <summary className="disclosure-trigger">
          <DisclosureTitle>View all monthly values for {year}</DisclosureTitle>
        </summary>
        <table>
          <thead>
            <tr>
              <th>Reference month</th>
              <th>StatCan average</th>
              <th>Quality flag</th>
              {hasSourceValues && <th>Source value (published basis)</th>}
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.month}>
                <td>{referenceMonth(p.month)}</td>
                <td>
                  {p.value == null
                    ? p.missingReason
                    : displayedPrice(p.value, basis)}
                </td>
                <td>{p.flags || "None"}</td>
                {hasSourceValues && (
                  <td>
                    {p.sourceValue == null
                      ? "Not published"
                      : `$${p.sourceValue.toFixed(2)}`}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

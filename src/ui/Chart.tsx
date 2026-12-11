import { useId, useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import type { GoalRecord } from "../domain/data";
import {
  dateFromNumber,
  dateNumber,
  extents,
  interpolate,
  scale,
  shortDate,
  showDate,
  showNumber,
  statistics,
  type PlotPoint,
  type Series,
} from "../domain/analytics";
import { referenceConsistent } from "../domain/import";
import { dateBasisLabels } from "../domain/timeline-date";
import { Badge, Empty } from "./components";

const width = 720;
const height = 265;
const plot = { left: 62, right: 650, top: 24, bottom: 220 };
const styles = ["", "8 6", "2 6", "12 5 2 5"];

function uniqueReferences(points: PlotPoint[]) {
  const first = points[0].row.result.reference;
  const relevant = first.low !== null || first.high !== null;
  if (
    !relevant ||
    !points.every(
      ({ row }) =>
        referenceConsistent(row.result) &&
        row.result.reference.low === first.low &&
        row.result.reference.high === first.high &&
        row.result.reference.raw === first.raw,
    )
  )
    return null;
  return first;
}

export function Chart({
  series,
  title,
  showReferences = true,
  range,
  goals = [],
  variant = 0,
  compact = false,
}: {
  series: Series;
  title: string;
  showReferences?: boolean;
  range?: [string, string];
  goals?: GoalRecord[];
  variant?: number;
  compact?: boolean;
}) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const { points } = series;
  const ref = showReferences ? uniqueReferences(points) : null;
  const visibleGoals = goals.filter((goal) => goal.unit.trim() === series.unit);
  const refNumbers = ref
    ? [ref.low, ref.high].filter((v): v is number => v !== null)
    : [];
  const goalNumbers = visibleGoals.flatMap((goal) =>
    [goal.low, goal.high].filter((v): v is number => v !== null),
  );
  const [yMin, yMax] = extents([
    ...points.map((point) => point.y),
    ...refNumbers,
    ...goalNumbers,
  ]);
  const [xMin, xMax] =
    range && range[0] !== range[1]
      ? [dateNumber(range[0]), dateNumber(range[1])]
      : extents(
          points.map((point) => point.x),
          true,
        );
  const x = (n: number) =>
    plot.left + scale(n, xMin, xMax) * (plot.right - plot.left);
  const y = (n: number) =>
    plot.bottom - scale(n, yMin, yMax) * (plot.bottom - plot.top);
  const xTicks = Array.from({ length: 5 }, (_, i) =>
    interpolate(xMin, xMax, i / 4),
  );
  const yTicks = Array.from({ length: 5 }, (_, i) =>
    interpolate(yMin, yMax, i / 4),
  );
  const selected = active === null ? null : points[active];
  const stats = statistics(points);
  const line = points.map((point) => `${x(point.x)},${y(point.y)}`).join(" ");
  return (
    <div className={`chart chart-tone-${variant % 6}`}>
      <div className="chart-caption">
        <span>
          {series.unit}
          {series.method ? ` · ${series.method}` : ""}
          {series.specimen ? ` · ${series.specimen}` : ""}
        </span>
        {points.length === 1 && <Badge>Одно измерение</Badge>}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={compact ? "chart-svg compact" : "chart-svg"}
        role="img"
        aria-labelledby={id}
      >
        <title id={id}>
          {title}: {points.length} точек, {series.unit}
        </title>
        <defs>
          <clipPath id={`${id}-clip`}>
            <rect
              x={plot.left}
              y={plot.top}
              width={plot.right - plot.left}
              height={plot.bottom - plot.top}
            />
          </clipPath>
        </defs>
        {yTicks.map((tick, index) => (
          <g key={index}>
            <line
              className="chart-grid"
              x1={plot.left}
              x2={plot.right}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text
              className="chart-axis"
              x={plot.left - 10}
              y={y(tick) + 4}
              textAnchor="end"
            >
              {showNumber(tick)}
            </text>
          </g>
        ))}
        <g clipPath={`url(#${id}-clip)`}>
          {ref && (
            <rect
              className="chart-reference"
              x={plot.left}
              y={y(ref.high ?? yMax)}
              width={plot.right - plot.left}
              height={Math.max(1, y(ref.low ?? yMin) - y(ref.high ?? yMax))}
            />
          )}
          {visibleGoals.flatMap((goal) => {
            const start = Math.max(
              xMin,
              goal.validFrom ? dateNumber(goal.validFrom) : xMin,
            );
            const end = Math.min(
              xMax,
              goal.validTo ? dateNumber(goal.validTo) : xMax,
            );
            if (start > end) return [];
            return [goal.low, goal.high].flatMap((bound, i) =>
              bound !== null
                ? [
                    <line
                      key={`${goal.id}-${i}`}
                      className="chart-goal"
                      x1={x(start)}
                      x2={x(end)}
                      y1={y(bound)}
                      y2={y(bound)}
                    />,
                  ]
                : [],
            );
          })}
          {points.length > 1 && (
            <polyline
              data-testid="trend-line"
              className="chart-line"
              points={line}
              strokeDasharray={styles[variant % styles.length]}
            />
          )}
        </g>
        {points.map((point, index) => (
          <g
            key={point.row.id}
            className="chart-point"
            transform={`translate(${x(point.x)} ${y(point.y)})`}
            onMouseEnter={() => setActive(index)}
            onMouseLeave={() => setActive(null)}
          >
            <title>
              {showDate(point.date)} (
              {dateBasisLabels[point.dateBasis].toLocaleLowerCase("ru")}) ·{" "}
              {point.row.result.value.raw} {series.unit}
            </title>
            <circle className="chart-point-hit" r={10} />
            {variant % 3 === 1 ? (
              <rect x={-4} y={-4} width={8} height={8} />
            ) : variant % 3 === 2 ? (
              <path d="M0 -5L5 0L0 5L-5 0Z" />
            ) : (
              <circle r={4.5} />
            )}
          </g>
        ))}
        {xTicks.map((tick, index) => (
          <text
            key={index}
            className="chart-axis"
            x={x(tick)}
            y={plot.bottom + 27}
            textAnchor="middle"
          >
            {shortDate(dateFromNumber(tick))}
          </text>
        ))}
      </svg>
      <div className="chart-footer">
        <div className="chart-legend">
          <span>
            <i className="legend-line" />
            Измерения
          </span>
          {ref && (
            <span>
              <i className="legend-range" />
              Референс бланка
            </span>
          )}
          {visibleGoals.length > 0 && (
            <span>
              <i className="legend-goal" />
              Личная цель
            </span>
          )}
        </div>
        {selected && (
          <span className="chart-hover">
            {showDate(selected.date)} (
            {dateBasisLabels[selected.dateBasis].toLocaleLowerCase("ru")}) ·{" "}
            {selected.row.result.value.raw} {series.unit}
          </span>
        )}
      </div>
      {showReferences &&
        !ref &&
        points.some(({ row }) => row.result.reference.raw) && (
          <p className="muted chart-note">
            Референсы различаются или требуют сверки. См. историю измерений.
          </p>
        )}
      {!compact && stats && (
        <dl className="stats">
          {[
            ["Измерения", stats.count],
            ["Минимум", stats.min],
            ["Медиана", stats.median],
            ["Среднее", stats.mean],
            ["Максимум", stats.max],
          ].map(([label, number]) => (
            <div key={String(label)}>
              <dt>{String(label)}</dt>
              <dd>{showNumber(Number(number))}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function NoChart({
  description = "Добавьте числовое измерение с датой и единицей, чтобы увидеть его на графике.",
}: {
  description?: string;
}) {
  return (
    <Empty
      icon={<ChartNoAxesCombined size={22} />}
      title="Пока нет точек для графика"
      description={description}
    />
  );
}

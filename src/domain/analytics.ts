import Decimal from "decimal.js";
import type { DataSet, GoalRecord, MeasurementRecord } from "./data";
import type { DateBasis } from "./timeline-date";
import {
  normalizeName,
  normalizeUnit,
  numberFromSource,
  referenceBounds,
} from "./import";

export const DAY = 86_400_000;
export const dateNumber = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const dateFromNumber = (time: number) =>
  new Date(time).toISOString().slice(0, 10);
const ruDate = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
const ruShort = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const values = new Intl.NumberFormat("ru-RU", { maximumSignificantDigits: 8 });
export const showDate = (date: string | null) =>
  date ? ruDate.format(dateNumber(date)) : "Не указана";
export const shortDate = (date: string) => ruShort.format(dateNumber(date));
export const showNumber = (value: number | Decimal) =>
  values.format(Number(value));

export function sortMeasurements(rows: MeasurementRecord[]) {
  return [...rows].sort(
    (a, b) =>
      (a.collectedOn ?? "").localeCompare(b.collectedOn ?? "") ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.result.sourceRow - b.result.sourceRow,
  );
}

export function labStatus(
  row: MeasurementRecord,
): "above" | "below" | "within" | "unknown" {
  const { result } = row;
  const number = numberFromSource(result);
  const bounds = referenceBounds(result);
  if (
    !number ||
    result.value.kind !== "numeric" ||
    !normalizeUnit(result.unit) ||
    !bounds
  )
    return "unknown";
  const { low, high } = bounds;
  if (
    low &&
    (number.lt(low.number) || (low.exclusive && number.eq(low.number)))
  )
    return "below";
  if (
    high &&
    (number.gt(high.number) || (high.exclusive && number.eq(high.number)))
  )
    return "above";
  return "within";
}

export function targetStatus(row: MeasurementRecord, goal: GoalRecord) {
  const date = row.collectedOn;
  const number = numberFromSource(row.result);
  if (
    goal.biomarkerId !== row.biomarkerId ||
    !date ||
    !number ||
    row.result.value.kind !== "numeric" ||
    normalizeUnit(row.result.unit) !== normalizeUnit(goal.unit) ||
    (goal.validFrom && goal.validFrom > date) ||
    (goal.validTo && goal.validTo < date)
  )
    return "unknown";
  return (goal.low !== null && number.lt(goal.low)) ||
    (goal.high !== null && number.gt(goal.high))
    ? "outside"
    : "within";
}

export type PlotPoint = {
  date: string;
  dateBasis: DateBasis;
  x: number;
  y: number;
  row: MeasurementRecord;
};
export type Series = {
  key: string;
  unit: string;
  method: string | null;
  specimen: string | null;
  points: PlotPoint[];
};

export function timeline(data: DataSet, markerId: string, from = "", to = "") {
  const studies = new Map(data.studies.map((study) => [study.id, study]));
  const history = sortMeasurements(
    data.measurements.filter(
      (row) =>
        row.biomarkerId === markerId &&
        ((!from && !to) ||
          (row.collectedOn &&
            (!from || row.collectedOn >= from) &&
            (!to || row.collectedOn <= to))),
    ),
  );
  const series = new Map<string, Series>();
  const excluded: MeasurementRecord[] = [];
  for (const row of history) {
    const { result, collectedOn } = row;
    const unit = normalizeUnit(result.unit);
    const number = numberFromSource(result);
    if (!collectedOn || result.value.kind !== "numeric" || !number || !unit) {
      excluded.push(row);
      continue;
    }
    const specimen =
      result.specimen ?? studies.get(row.studyId)?.specimen ?? null;
    const method = result.method;
    const key = JSON.stringify([
      unit,
      normalizeName(method),
      normalizeName(specimen),
    ]);
    let group = series.get(key);
    if (!group) {
      group = { key, unit, method, specimen, points: [] };
      series.set(key, group);
    }
    group.points.push({
      date: collectedOn,
      dateBasis: studies.get(row.studyId)?.dateBasis ?? "unknown",
      x: dateNumber(collectedOn),
      y: number.toNumber(),
      row,
    });
  }
  return { history, series: [...series.values()], excluded };
}

export function statistics(points: PlotPoint[]) {
  const numbers = points
    .flatMap((point) => {
      const parsed = numberFromSource(point.row.result);
      return parsed ? [parsed] : [];
    })
    .sort((a, b) => a.comparedTo(b));
  const count = numbers.length;
  if (!count) return null;
  const sum = numbers.reduce(
    (total, value) => total.plus(value),
    new Decimal(0),
  );
  const mid = Math.floor(count / 2);
  return {
    count,
    min: numbers[0],
    max: numbers[count - 1],
    mean: sum.div(count),
    median:
      count % 2 ? numbers[mid] : numbers[mid - 1].plus(numbers[mid]).div(2),
  };
}

export function extents(values: number[], dayAxis = false): [number, number] {
  let low = Math.min(...values);
  let high = Math.max(...values);
  if (low === high) {
    const pad = dayAxis
      ? DAY
      : low === 0
        ? 1
        : Math.max(Number.MIN_VALUE, Math.abs(low) * 0.1);
    low -= pad;
    high += pad;
  }
  // The graph uses Decimal scaling if the span is larger than Number range.
  return [
    Number.isFinite(low) ? low : -Number.MAX_VALUE,
    Number.isFinite(high) ? high : Number.MAX_VALUE,
  ];
}

export function scale(value: number, min: number, max: number) {
  return new Decimal(value)
    .minus(min)
    .div(new Decimal(max).minus(min))
    .toNumber();
}

export function interpolate(min: number, max: number, ratio: number) {
  return new Decimal(max).minus(min).times(ratio).plus(min).toNumber();
}

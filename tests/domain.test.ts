import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  dateField,
  numberFromSource,
  parseDecimal,
  parseImport,
  referenceConsistent,
} from "../src/domain/import";
import { emptyData } from "../src/domain/data";
import {
  applyImport,
  initialReview,
  reviewRows,
} from "../src/application/import-review";
import { makeDemo, sample } from "../src/application/examples";
import { resolveTimelineDate } from "../src/domain/timeline-date";
import {
  dateNumber,
  labStatus,
  scale,
  statistics,
  timeline,
} from "../src/domain/analytics";

const hash = "a".repeat(64);

it("выбирает взятие, поступление или регистрацию в порядке приоритета", () => {
  const source = { receivedDate: "2030-01-16", registeredDate: "2030-01-14" };
  expect(resolveTimelineDate("2030-01-15", source)).toEqual({
    date: "2030-01-15",
    basis: "collection",
  });
  expect(resolveTimelineDate(null, source)).toEqual({
    date: "2030-01-16",
    basis: "received",
  });
  expect(resolveTimelineDate(null, { ...source, receivedDate: null })).toEqual({
    date: "2030-01-14",
    basis: "registered",
  });
  expect(resolveTimelineDate(null, {})).toEqual({
    date: null,
    basis: "unknown",
  });
  const payload = sample();
  payload.study.collectionDate = null;
  payload.source = {
    ...payload.source,
    reportDate: "2030-01-18",
    receivedDate: "2030-02-29",
  };
  expect(() => parseImport(JSON.stringify(payload))).toThrow(
    "source.receivedDate",
  );
  delete payload.source.receivedDate;
  const data = emptyData();
  const rows = initialReview(payload, data).map((row) => ({
    ...row,
    match: "new",
    checked: true,
  }));
  expect(
    applyImport(data, payload, rows, hash, "paste").studies[0].collectionDate,
  ).toBeNull();
});

it("сохраняет запасную дату и распознаёт повтор того же импорта", () => {
  const data = emptyData();
  const payload = sample();
  payload.study.collectionDate = null;
  payload.source.receivedDate = "2030-01-16";
  payload.source.registeredDate = "2030-01-14";
  const rows = initialReview(payload, data).map((row) => ({
    ...row,
    match: "new",
    checked: true,
  }));
  const imported = applyImport(data, payload, rows, hash, "paste");
  expect(imported.studies[0]).toMatchObject({
    collectionDate: "2030-01-16",
    originalCollectionDate: null,
    dateBasis: "received",
  });
  expect(
    imported.measurements.every((row) => row.collectedOn === "2030-01-16"),
  ).toBe(true);
  expect(
    timeline(imported, imported.biomarkers[0].id).series[0].points[0],
  ).toMatchObject({ date: "2030-01-16", dateBasis: "received" });
  expect(
    reviewRows(imported, payload, initialReview(payload, imported)).every(
      (row) => row.duplicate,
    ),
  ).toBe(true);
});

describe("контракт импорта", () => {
  it("проверяет JSON, версию, дату, строгие поля и числа", () => {
    expect(parseImport(JSON.stringify(sample()))).toEqual(sample());
    expect(() => parseImport("```json")).toThrow("Некорректный JSON");
    expect(() =>
      parseImport(JSON.stringify({ ...sample(), schemaVersion: "2.0" })),
    ).toThrow("1.0");
    expect(() =>
      parseImport(JSON.stringify({ ...sample(), hidden: 1 })),
    ).toThrow("Проверьте поля");
    expect(dateField.safeParse("2030-02-29").success).toBe(false);
    expect(dateField.safeParse("2032-02-29").success).toBe(true);
    const nonfinite = JSON.stringify(sample()).replace(
      '"number":12.3',
      '"number":1e999',
    );
    expect(() => parseImport(nonfinite)).toThrow("Проверьте поля");
  });

  it("отличает порог, текст и значение, требующее сверки", () => {
    const payload = sample();
    payload.results[0].value = {
      kind: "bounded",
      raw: "≤ 12,3",
      number: 12.3,
      operator: "<=",
      text: null,
    };
    payload.results[1].value = {
      kind: "qualitative",
      raw: "Учебное состояние",
      number: null,
      operator: null,
      text: "Учебное состояние",
    };
    expect(parseImport(JSON.stringify(payload))).toEqual(payload);
    expect(numberFromSource(payload.results[0])?.toString()).toBe("12.3");
    expect(numberFromSource(payload.results[1])).toBeNull();
    payload.results[0].value.number = 123;
    const data = emptyData();
    const review = initialReview(payload, data).map((row) => ({
      ...row,
      match: "new",
      checked: true,
    }));
    expect(reviewRows(data, payload, review)[0].ready).toBe(false);
    expect(() => applyImport(data, payload, review, hash, "paste")).toThrow(
      "Завершите сверку",
    );
  });

  it("сохраняет десятичные значения при вводе с запятой", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -999_999, max: 999_999 }),
        (coefficient) => {
          const standard = (coefficient / 100).toFixed(2);
          expect(parseDecimal(standard.replace(".", ","))?.eq(standard)).toBe(
            true,
          );
        },
      ),
    );
    expect(parseDecimal("1e999")).toBeNull();
    expect(parseDecimal("1e-999")).toBeNull();
    expect(parseDecimal("12,3.4")).toBeNull();
  });
});

describe("аналитика", () => {
  it("использует календарный интервал и реальные значения для статистики", async () => {
    const data = await makeDemo();
    const { points } = timeline(data, data.biomarkers[0].id).series[0];
    const dates = points.map((point) => point.date);
    const ratio = scale(
      dateNumber(dates[1]),
      dateNumber(dates[0]),
      dateNumber(dates[5]),
    );
    expect(ratio).toBeCloseTo(18 / 151, 6);
    expect(statistics(points)?.median.toString()).toBe("14.75");
    expect(statistics(points)?.count).toBe(6);
  });

  it("разделяет методы, единицы и биоматериалы, оставляет пороги в истории", async () => {
    const data = await makeDemo();
    const id = data.biomarkers[0].id;
    const records = data.measurements.filter((row) => row.biomarkerId === id);
    records[0].result.method = "Другой учебный метод";
    records[1].result.unit = "пр. ед.";
    records[2].result.specimen = "Другой образец";
    records[3].result.value = {
      ...records[3].result.value,
      raw: `< ${records[3].result.value.raw}`,
      kind: "bounded",
      operator: "<",
    };
    records[4].result.unit = null;
    const result = timeline(data, id);
    expect(result.history).toHaveLength(6);
    expect(result.excluded).toHaveLength(2);
    expect(result.series.map((series) => series.points.length)).toEqual([
      1, 1, 1, 1,
    ]);
    expect(labStatus(records[3])).toBe("unknown");
  });

  it("не оценивает результат по неподтверждённым числовым границам", async () => {
    const data = await makeDemo();
    const row = data.measurements[0];
    expect(labStatus(row)).toBe("within");
    row.result.reference.low = 11;
    expect(referenceConsistent(row.result)).toBe(false);
    expect(labStatus(row)).toBe("unknown");
  });

  it("сравнивает исходные десятичные значения и учитывает строгую границу", async () => {
    const row = (await makeDemo()).measurements[0];
    row.result.value = {
      ...row.result.value,
      raw: "12,0000000000000002",
      number: 12,
    };
    row.result.reference = {
      low: null,
      high: 12,
      raw: "≤ 12,0000000000000001",
      text: null,
    };
    expect(labStatus(row)).toBe("above");
    row.result.value.raw = "12,0000000000000001";
    expect(labStatus(row)).toBe("within");
    row.result.reference.raw = "< 12,0000000000000001";
    expect(labStatus(row)).toBe("above");
  });
});

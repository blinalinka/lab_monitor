import { applyImport, initialReview } from "./import-review";
import { emptyData, type DataSet } from "../domain/data";
import type { Payload, ResultDraft } from "../domain/import";
import { sha256 } from "../infrastructure/backup";

function demoRow(sourceRow: number, name: string, number: number): ResultDraft {
  return {
    sourceRow,
    name,
    value: {
      kind: "numeric",
      raw: String(number).replace(".", ","),
      number,
      operator: null,
      text: null,
    },
    unit: "усл. ед.",
    reference: { raw: "10–18", low: 10, high: 18, text: null },
    method: "Метод Пример",
    specimen: null,
    flags: [],
    confidence: "high",
    notes: null,
  };
}

export const sampleDates = [
  "2030-01-15",
  "2030-02-02",
  "2030-03-19",
  "2030-04-04",
  "2030-05-24",
  "2030-06-15",
];

export function sample(index = 0): Payload {
  return {
    schemaVersion: "1.0",
    source: {
      documentType: "lab_report",
      laboratory: "Лаборатория Пример",
      reportDate: null,
      language: "ru",
    },
    study: {
      collectionDate: sampleDates[index],
      specimen: "Биоматериал Пример",
      title: "Синтетическое исследование",
    },
    results: [
      demoRow(1, "Показатель А", [12.3, 14.4, 13.2, 15.8, 15.1, 17.4][index]),
      demoRow(2, "Показатель Б", [17.8, 17.2, 16.4, 16.1, 15.1, 14.7][index]),
    ],
    warnings: [],
  };
}

export async function makeDemo(): Promise<DataSet> {
  let data = emptyData();
  for (const index of sampleDates.keys()) {
    const payload = sample(index);
    const rows = initialReview(payload, data).map((row) => ({
      ...row,
      match: row.match || "new",
      checked: true,
    }));
    data = applyImport(
      data,
      payload,
      rows,
      await sha256(JSON.stringify(payload)),
      "manual",
    );
  }
  const time = new Date().toISOString();
  const category = {
    id: crypto.randomUUID(),
    name: "Учебные показатели",
    createdAt: time,
    updatedAt: time,
  };
  return {
    ...data,
    categories: [category],
    biomarkers: data.biomarkers.map((row) => ({
      ...row,
      categoryIds: [category.id],
      favorite: true,
    })),
  };
}

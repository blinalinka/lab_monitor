import type {
  BiomarkerRecord,
  DataSet,
  MeasurementRecord,
} from "../domain/data";
import { resolveTimelineDate } from "../domain/timeline-date";
import {
  comparableKind,
  ImportPayload,
  normalizeName,
  normalizeUnit,
  numberFromSource,
  Result,
  rowWarnings,
  type Payload,
  type ResultDraft,
} from "../domain/import";

export type Match = "new" | "unmatched" | string;
export type ReviewRow = {
  result: ResultDraft;
  match: Match;
  duplicateAction: "" | "skip" | "separate" | "replace";
  duplicateId: string;
  checked: boolean;
};

export function markerCompatible(
  marker: BiomarkerRecord,
  row: ResultDraft,
  specimen: string | null,
) {
  return (
    comparableKind(marker.resultKind) === comparableKind(row.value.kind) &&
    normalizeUnit(marker.canonicalUnit) === normalizeUnit(row.unit) &&
    normalizeName(marker.specimenType) ===
      normalizeName(row.specimen ?? specimen) &&
    normalizeName(marker.method) === normalizeName(row.method)
  );
}

function exactMatch(marker: BiomarkerRecord, row: ResultDraft) {
  return [marker.canonicalNameRu, ...marker.synonyms].some(
    (name) => normalizeName(name) === normalizeName(row.name),
  );
}

export function initialReview(payload: Payload, data: DataSet): ReviewRow[] {
  return payload.results.map((result) => {
    const matches = data.biomarkers.filter(
      (marker) =>
        exactMatch(marker, result) &&
        markerCompatible(marker, result, payload.study.specimen),
    );
    return {
      result,
      match: matches.length === 1 ? matches[0].id : "",
      duplicateAction: "",
      duplicateId: "",
      checked: false,
    };
  });
}

export function duplicateKey(
  payload: Payload,
  row: ResultDraft,
  markerId: string | null,
  timelineDate = resolveTimelineDate(
    payload.study.collectionDate,
    payload.source,
  ).date,
) {
  return JSON.stringify([
    timelineDate,
    markerId || normalizeName(row.name),
    normalizeName(payload.source.laboratory),
    row.value.kind,
    row.value.operator,
    numberFromSource(row)?.toString() ?? row.value.raw.trim(),
    normalizeUnit(row.unit),
  ]);
}

function duplicateIndex(data: DataSet, payload: Payload) {
  const studies = new Map(data.studies.map((study) => [study.id, study]));
  const index = new Map<string, Map<string, MeasurementRecord>>();
  for (const record of data.measurements) {
    for (const version of [record, ...record.previous]) {
      const study = studies.get(version.studyId);
      if (!study) continue;
      for (const [result, collectionDate] of [
        [version.result, study.collectionDate],
        [version.original, study.originalCollectionDate],
      ] as const) {
        const existing = {
          ...payload,
          study: { ...study, collectionDate },
          source: study.source,
        };
        for (const markerId of [version.biomarkerId, null]) {
          const key = duplicateKey(existing, result, markerId, collectionDate);
          let list = index.get(key);
          if (!list) {
            list = new Map();
            index.set(key, list);
          }
          list.set(record.id, record);
        }
      }
    }
  }
  return index;
}

function reviewRow(
  data: DataSet,
  payload: Payload,
  row: ReviewRow,
  duplicates: MeasurementRecord[],
  within: boolean,
) {
  const warnings = rowWarnings(row.result);
  const errors: string[] = [];
  const marker = data.biomarkers.find((item) => item.id === row.match);
  const named = data.biomarkers.filter((item) => exactMatch(item, row.result));
  if (!row.match)
    warnings.push(
      named.length
        ? "Выберите сопоставление показателя."
        : "Показателя пока нет в справочнике.",
    );
  if (marker && !markerCompatible(marker, row.result, payload.study.specimen)) {
    warnings.push(
      "Единица, метод, биоматериал или тип отличаются. На графике это будет отдельная серия.",
    );
  }
  if (row.match === "unmatched")
    warnings.push("Результат останется в исследовании и не попадёт на график.");
  if (!resolveTimelineDate(payload.study.collectionDate, payload.source).date)
    warnings.push(
      "Дата взятия не указана. Результат не попадёт на ось времени.",
    );
  if (!Result.safeParse(row.result).success)
    errors.push("Проверьте тип значения, обязательные поля и границы.");
  if (row.result.value.number !== null && !numberFromSource(row.result))
    errors.push("Исправьте число или исходное значение в карточке сверки.");
  const duplicate = duplicates.length > 0 || within;
  if (duplicate)
    warnings.push(
      within
        ? "В пакете уже есть такая строка."
        : "Найден возможный дубль в локальной базе.",
    );
  const validReplacement =
    row.duplicateAction !== "replace" ||
    duplicates.some((item) => item.id === row.duplicateId);
  const ready =
    (duplicate && row.duplicateAction === "skip") ||
    (row.checked &&
      !!row.match &&
      (marker || row.match === "new" || row.match === "unmatched") &&
      !errors.length &&
      ((!duplicate && !row.duplicateAction) ||
        (duplicate && !!row.duplicateAction && validReplacement)));
  return { warnings, errors, duplicates, duplicate, ready: Boolean(ready) };
}

export function reviewRows(data: DataSet, payload: Payload, rows: ReviewRow[]) {
  const index = duplicateIndex(data, payload);
  const earlier = new Set<string>();
  const markers = new Set(data.biomarkers.map((marker) => marker.id));
  return rows.map((row) => {
    const raw = duplicateKey(payload, row.result, null);
    const matched = duplicateKey(
      payload,
      row.result,
      markers.has(row.match) ? row.match : null,
    );
    const hits = new Map([
      ...(index.get(raw) ?? []),
      ...(index.get(matched) ?? []),
    ]);
    const within = earlier.has(raw) || earlier.has(matched);
    if (row.duplicateAction !== "skip") {
      earlier.add(raw);
      earlier.add(matched);
    }
    return reviewRow(data, payload, row, [...hits.values()], within);
  });
}

export function applyImport(
  data: DataSet,
  payload: Payload,
  rows: ReviewRow[],
  sourceHash: string,
  origin: "paste" | "manual",
  originalCollectionDate = payload.study.collectionDate,
): DataSet {
  ImportPayload.parse(payload);
  const replacements = rows
    .filter((row) => row.duplicateAction === "replace")
    .map((row) => row.duplicateId);
  if (new Set(replacements).size !== replacements.length)
    throw new Error("Одна запись выбрана для замены несколько раз.");
  if (
    rows.length !== payload.results.length ||
    !rows.every(
      (row, i) => row.result.sourceRow === payload.results[i].sourceRow,
    ) ||
    !reviewRows(data, payload, rows).every((check) => check.ready)
  ) {
    throw new Error("Завершите сверку всех строк перед сохранением.");
  }
  const writeRows = rows.filter((row) => row.duplicateAction !== "skip");
  if (!writeRows.length) return data;

  const time = new Date().toISOString();
  const timeline = resolveTimelineDate(
    payload.study.collectionDate,
    payload.source,
  );
  const studyId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const biomarkers = [...data.biomarkers];
  const measurements = [...data.measurements];
  for (const [index, row] of rows.entries()) {
    if (row.duplicateAction === "skip") continue;
    let markerId: string | null = row.match === "unmatched" ? null : row.match;
    if (row.match === "new") {
      // Reuse markers deliberately created for identical identities within the current review only.
      const reused = biomarkers
        .slice(data.biomarkers.length)
        .find(
          (marker) =>
            exactMatch(marker, row.result) &&
            markerCompatible(marker, row.result, payload.study.specimen),
        );
      const marker = reused ?? {
        id: crypto.randomUUID(),
        createdAt: time,
        updatedAt: time,
        canonicalNameRu: row.result.name.trim(),
        synonyms: [],
        categoryIds: [],
        specimenType: row.result.specimen ?? payload.study.specimen,
        canonicalUnit: row.result.unit,
        method: row.result.method,
        resultKind: row.result.value.kind,
        favorite: false,
      };
      if (!reused) biomarkers.push(marker);
      markerId = marker.id;
    }
    const replacement =
      row.duplicateAction === "replace"
        ? measurements.find((item) => item.id === row.duplicateId)
        : undefined;
    const result: MeasurementRecord = {
      id: replacement?.id ?? crypto.randomUUID(),
      createdAt: replacement?.createdAt ?? time,
      updatedAt: time,
      studyId,
      importBatchId: batchId,
      biomarkerId: markerId,
      collectedOn: timeline.date,
      original: payload.results[index],
      result: row.result,
      verificationStatus: "verified",
      previous: replacement
        ? [
            ...replacement.previous,
            {
              original: replacement.original,
              result: replacement.result,
              biomarkerId: replacement.biomarkerId,
              studyId: replacement.studyId,
              importBatchId: replacement.importBatchId,
              updatedAt: replacement.updatedAt,
            },
          ]
        : [],
    };
    if (replacement) measurements[measurements.indexOf(replacement)] = result;
    else measurements.push(result);
  }
  return {
    ...data,
    biomarkers,
    measurements,
    studies: [
      ...data.studies,
      {
        ...payload.study,
        collectionDate: timeline.date,
        dateBasis: timeline.basis,
        originalCollectionDate,
        id: studyId,
        source: payload.source,
        importBatchId: batchId,
        createdAt: time,
        updatedAt: time,
      },
    ],
    importBatches: [
      ...data.importBatches,
      {
        id: batchId,
        studyId,
        sourceHash,
        origin,
        schemaVersion: "1.0",
        createdAt: time,
        updatedAt: time,
        accepted: writeRows.length,
        skipped: rows.length - writeRows.length,
      },
    ],
  };
}

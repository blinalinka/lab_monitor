import { z } from "zod";
import {
  dateField,
  nonempty,
  notesField,
  Result,
  resultKinds,
  Source,
  StudyDraft,
  textField,
} from "./import";
import { dateBases, resolveTimelineDate } from "./timeline-date";

const id = z.uuid();
const stamp = z.iso.datetime();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const recorded = { id, createdAt: stamp, updatedAt: stamp };

export const Category = z.strictObject({ ...recorded, name: nonempty });
export const Biomarker = z.strictObject({
  ...recorded,
  canonicalNameRu: nonempty,
  synonyms: z.array(nonempty).max(100),
  categoryIds: z.array(id).max(100),
  specimenType: textField.nullable(),
  canonicalUnit: textField.nullable(),
  method: textField.nullable(),
  resultKind: z.enum(resultKinds),
  favorite: z.boolean(),
});

export const Study = StudyDraft.extend({
  ...recorded,
  source: Source,
  importBatchId: id,
  originalCollectionDate: dateField.nullable(),
  dateBasis: z.enum(dateBases),
});

export const Measurement = z.strictObject({
  ...recorded,
  studyId: id,
  biomarkerId: id.nullable(),
  importBatchId: id,
  collectedOn: dateField.nullable(),
  original: Result,
  result: Result,
  verificationStatus: z.literal("verified"),
  previous: z
    .array(
      z.strictObject({
        original: Result,
        result: Result,
        biomarkerId: id.nullable(),
        studyId: id,
        importBatchId: id,
        updatedAt: stamp,
      }),
    )
    .max(1000),
});

export const Batch = z.strictObject({
  ...recorded,
  schemaVersion: z.literal("1.0"),
  sourceHash: hash,
  origin: z.enum(["paste", "manual"]),
  studyId: id,
  accepted: z.number().int().min(1).max(2000),
  skipped: z.number().int().min(0).max(2000),
});

export const GoalRange = z
  .strictObject({
    ...recorded,
    biomarkerId: id,
    label: nonempty,
    unit: nonempty,
    low: z.number().finite().nullable(),
    high: z.number().finite().nullable(),
    validFrom: dateField.nullable(),
    validTo: dateField.nullable(),
    sourceNote: notesField,
  })
  .superRefine((goal, ctx) => {
    if (
      (goal.low === null && goal.high === null) ||
      (goal.low !== null && goal.high !== null && goal.low > goal.high) ||
      (goal.validFrom && goal.validTo && goal.validFrom > goal.validTo)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Проверьте границы и срок действия цели.",
      });
    }
  });

export const SavedView = z
  .strictObject({
    ...recorded,
    name: nonempty,
    markerIds: z.array(id).min(1).max(12),
    from: dateField.nullable(),
    to: dateField.nullable(),
    showReferences: z.boolean(),
  })
  .refine((view) => !view.from || !view.to || view.from <= view.to);

export const Preferences = z.strictObject({
  theme: z.enum(["light", "dark", "system"]),
  columns: z
    .array(z.enum(["date", "value", "unit", "category", "status"]))
    .max(5),
});

export const Data = z.strictObject({
  categories: z.array(Category),
  biomarkers: z.array(Biomarker),
  studies: z.array(Study),
  measurements: z.array(Measurement),
  importBatches: z.array(Batch),
  goals: z.array(GoalRange),
  views: z.array(SavedView),
  preferences: Preferences,
});

export type DataSet = z.infer<typeof Data>;
export type MeasurementRecord = z.infer<typeof Measurement>;
export type BiomarkerRecord = z.infer<typeof Biomarker>;
export type StudyRecord = z.infer<typeof Study>;
export type StudyV1 = Omit<StudyRecord, "dateBasis">;
export type PreferencesRecord = z.infer<typeof Preferences>;
export type GoalRecord = z.infer<typeof GoalRange>;
export type ViewRecord = z.infer<typeof SavedView>;

export const collections = [
  "categories",
  "biomarkers",
  "studies",
  "measurements",
  "importBatches",
  "goals",
  "views",
] as const;

export function emptyData(): DataSet {
  return {
    categories: [],
    biomarkers: [],
    studies: [],
    measurements: [],
    importBatches: [],
    goals: [],
    views: [],
    preferences: {
      theme: "system",
      columns: ["date", "value", "unit", "category", "status"],
    },
  };
}

export function validateData(input: unknown): DataSet {
  const parsed = Data.safeParse(input);
  if (!parsed.success)
    throw new Error("Содержимое базы не соответствует схеме Lab Monitor.");
  const data = parsed.data;
  const ids = (key: (typeof collections)[number]) =>
    new Set(data[key].map((row) => row.id));
  for (const key of collections) {
    if (ids(key).size !== data[key].length)
      throw new Error("В базе повторяются идентификаторы.");
  }
  const markerIds = ids("biomarkers");
  const categoryIds = ids("categories");
  const studies = new Map(data.studies.map((study) => [study.id, study]));
  const batches = new Map(data.importBatches.map((batch) => [batch.id, batch]));
  const consistent =
    data.biomarkers.every((row) =>
      row.categoryIds.every((key) => categoryIds.has(key)),
    ) &&
    data.studies.every((row) => {
      const { date, basis } = resolveTimelineDate(
        row.dateBasis === "collection" ? row.collectionDate : null,
        row.source,
      );
      return (
        batches.get(row.importBatchId)?.studyId === row.id &&
        date === row.collectionDate &&
        basis === row.dateBasis
      );
    }) &&
    data.importBatches.every(
      (row) => studies.get(row.studyId)?.importBatchId === row.id,
    ) &&
    data.measurements.every((row) => {
      const study = studies.get(row.studyId);
      return (
        study &&
        study.importBatchId === row.importBatchId &&
        study.collectionDate === row.collectedOn &&
        (!row.biomarkerId || markerIds.has(row.biomarkerId)) &&
        row.previous.every(
          (revision) =>
            (!revision.biomarkerId || markerIds.has(revision.biomarkerId)) &&
            studies.get(revision.studyId)?.importBatchId ===
              revision.importBatchId,
        )
      );
    }) &&
    data.goals.every((row) => markerIds.has(row.biomarkerId)) &&
    data.views.every((row) => row.markerIds.every((key) => markerIds.has(key)));
  if (!consistent)
    throw new Error(
      "Связи между записями повреждены. Текущая база не изменена.",
    );
  return data;
}

export function dateBasisFromV1(
  study: Pick<StudyV1, "collectionDate">,
): "collection" | "unknown" {
  return study.collectionDate === null ? "unknown" : "collection";
}

export function migrateDataV1(input: unknown): DataSet {
  const legacy = Data.extend({
    studies: z.array(Study.omit({ dateBasis: true })),
  }).safeParse(input);
  if (!legacy.success)
    throw new Error("Содержимое резервной копии v1 не соответствует её схеме.");
  return validateData({
    ...legacy.data,
    studies: legacy.data.studies.map((study) => ({
      ...study,
      dateBasis: dateBasisFromV1(study),
    })),
  });
}

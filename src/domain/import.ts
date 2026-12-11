import Decimal from "decimal.js";
import { z } from "zod";

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const textField = z.string().max(512);
export const nonempty = textField.refine((value) => value.trim().length > 0);
export const notesField = z.string().max(4000).nullable();
export const dateField = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
});

export const resultKinds = [
  "numeric",
  "qualitative",
  "bounded",
  "text",
] as const;
export const operators = ["<", "<=", ">", ">="] as const;
export const flags = [
  "ocr_uncertain",
  "date_uncertain",
  "unit_uncertain",
  "reference_uncertain",
  "name_uncertain",
  "illegible",
] as const;

export const Source = z.strictObject({
  documentType: z.literal("lab_report"),
  laboratory: textField.nullable(),
  reportDate: dateField.nullable(),
  receivedDate: dateField.nullable().optional(),
  registeredDate: dateField.nullable().optional(),
  language: z.string().min(2).max(16),
});

export const StudyDraft = z.strictObject({
  collectionDate: dateField.nullable(),
  specimen: textField.nullable(),
  title: textField.nullable(),
});

export const Result = z.strictObject({
  sourceRow: z.number().int().positive().max(100_000),
  name: nonempty,
  value: z
    .strictObject({
      kind: z.enum(resultKinds),
      raw: nonempty,
      number: z.number().finite().nullable(),
      operator: z.enum(operators).nullable(),
      text: textField.nullable(),
    })
    .superRefine((value, ctx) => {
      const numeric = value.kind === "numeric" || value.kind === "bounded";
      const operatorRequired = value.kind === "bounded";
      if (
        (value.number !== null) !== numeric ||
        (value.operator !== null) !== operatorRequired ||
        (numeric ? value.text !== null : !value.text?.trim())
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Тип результата не соответствует его полям.",
        });
      }
    }),
  unit: textField.nullable(),
  reference: z
    .strictObject({
      raw: textField.nullable(),
      low: z.number().finite().nullable(),
      high: z.number().finite().nullable(),
      text: textField.nullable(),
    })
    .superRefine((ref, ctx) => {
      if (ref.low !== null && ref.high !== null && ref.low > ref.high) {
        ctx.addIssue({
          code: "custom",
          message: "Нижняя граница выше верхней.",
        });
      }
    }),
  method: textField.nullable(),
  specimen: textField.nullable(),
  flags: z.array(z.enum(flags)).max(flags.length),
  confidence: z.enum(["high", "medium", "low"]),
  notes: notesField,
});

export const ImportPayload = z
  .strictObject({
    schemaVersion: z.literal("1.0"),
    source: Source,
    study: StudyDraft,
    results: z.array(Result).min(1).max(2000),
    warnings: z.array(textField).max(100),
  })
  .superRefine(({ results }, ctx) => {
    const seen = new Set<number>();
    for (const [index, row] of results.entries()) {
      if (seen.has(row.sourceRow)) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "sourceRow"],
          message: "Номер строки повторяется.",
        });
      }
      seen.add(row.sourceRow);
    }
  });

export type ResultDraft = z.infer<typeof Result>;
export type Payload = z.infer<typeof ImportPayload>;

export function parseImport(text: string): Payload {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES)
    throw new Error("Вставьте JSON объёмом до 2 МБ.");
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Error(
      "Некорректный JSON. Вставьте один объект без обёртки Markdown.",
    );
  }
  const result = ImportPayload.safeParse(input);
  if (!result.success) {
    const version =
      input && typeof input === "object" && "schemaVersion" in input
        ? input.schemaVersion
        : null;
    if (version !== "1.0")
      throw new Error("Ожидается версия схемы импорта 1.0.");
    const problems = result.error.issues.slice(0, 5).map((issue) => {
      const path = issue.path.join(".");
      return `${path || "корень"} — ${issue.code === "custom" ? issue.message : "неверный формат"}`;
    });
    throw new Error(`Проверьте поля JSON. ${problems.join("; ")}`);
  }
  return result.data;
}

export function parseDecimal(raw: string): Decimal | null {
  const text = raw
    .trim()
    .replace(/\u2212/g, "-")
    .replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d{1,3})?$/.test(text))
    return null;
  const value = new Decimal(text);
  return value.isFinite() &&
    Number.isFinite(value.toNumber()) &&
    (value.isZero() || value.toNumber() !== 0)
    ? value
    : null;
}

export function numberFromSource(row: ResultDraft): Decimal | null {
  const { kind, raw, number, operator } = row.value;
  if (number === null || (kind !== "numeric" && kind !== "bounded"))
    return null;
  let source = raw.trim().replace(/^≤/, "<=").replace(/^≥/, ">=");
  if (kind === "bounded") {
    const prefix = source.match(/^(<=|>=|<|>)/)?.[0];
    if (prefix !== operator || !prefix) return null;
    source = source.slice(prefix.length);
  }
  const parsed = parseDecimal(source);
  return parsed && parsed.toNumber() === number ? parsed : null;
}

export function rowWarnings(row: ResultDraft): string[] {
  const warnings: string[] = [];
  if (row.confidence !== "high" || row.flags.length)
    warnings.push("В источнике есть неопределённые поля.");
  if (row.value.number !== null && !numberFromSource(row))
    warnings.push("Исходное значение и число расходятся.");
  if (row.value.number !== null && !row.unit?.trim())
    warnings.push("Единица измерения не указана.");
  if (
    row.reference.raw &&
    row.reference.low === null &&
    row.reference.high === null
  )
    warnings.push("Референс оставлен текстом.");
  if (!referenceConsistent(row))
    warnings.push("Границы референса требуют сверки.");
  return warnings;
}

export function referenceConsistent(row: ResultDraft): boolean {
  return (
    (row.reference.low === null && row.reference.high === null) ||
    !!referenceBounds(row)
  );
}

type Bound = { number: Decimal; exclusive: boolean };

export function referenceBounds(
  row: ResultDraft,
): { low?: Bound; high?: Bound } | null {
  const { low, high, raw } = row.reference;
  if ((low === null && high === null) || !raw) return null;
  const value = raw.trim();
  if (low !== null && high !== null) {
    const range = value.match(/^([+−-]?[\d.,]+)\s*[-–—]\s*([+−-]?[\d.,]+)$/);
    if (!range) return null;
    const min = parseDecimal(range[1]);
    const max = parseDecimal(range[2]);
    if (min?.toNumber() !== low || max?.toNumber() !== high || min.gt(max))
      return null;
    return {
      low: { number: min, exclusive: false },
      high: { number: max, exclusive: false },
    };
  }
  const bound = value.match(/^(<=|>=|<|>|≤|≥)\s*([+−-]?[\d.,]+)$/);
  if (!bound) return null;
  const number = parseDecimal(bound[2]);
  if (!number || number.toNumber() !== (low ?? high)) return null;
  if (low !== null && [">=", ">", "≥"].includes(bound[1]))
    return { low: { number, exclusive: bound[1] === ">" } };
  if (high !== null && ["<=", "<", "≤"].includes(bound[1]))
    return { high: { number, exclusive: bound[1] === "<" } };
  return null;
}

export function comparableKind(kind: ResultDraft["value"]["kind"]) {
  return kind === "bounded" ? "numeric" : kind;
}

export function normalizeName(value: string | null) {
  return (value ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("ru");
}

// Unit symbols can be case-sensitive, so normalization only trims and normalizes Unicode.
export function normalizeUnit(value: string | null) {
  return (value ?? "").normalize("NFC").trim();
}

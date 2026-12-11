import { z } from "zod";
import packageMetadata from "../../package.json" with { type: "json" };
import {
  collections,
  migrateDataV1,
  validateData,
  type DataSet,
} from "../domain/data";

export const BACKUP_LIMIT = 25 * 1024 * 1024;
const Envelope = z.strictObject({
  format: z.literal("lab-monitor-backup"),
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  appVersion: z
    .string()
    .regex(
      /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
    ),
  exportedAt: z.iso.datetime(),
  data: z.unknown(),
  attachments: z.array(z.never()).length(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

function canonical(input: unknown): string {
  if (Array.isArray(input)) return `[${input.map(canonical).join(",")}]`;
  if (input && typeof input === "object") {
    const record = input as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(input);
}

export async function sha256(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function exportBackup(data: DataSet) {
  const sorted = validateData(data);
  for (const key of collections)
    sorted[key].sort((a, b) => a.id.localeCompare(b.id));
  const core = {
    format: "lab-monitor-backup",
    schemaVersion: 2,
    data: sorted,
    attachments: [],
  };
  const json = JSON.stringify(
    {
      ...core,
      exportedAt: new Date().toISOString(),
      appVersion: packageMetadata.version,
      sha256: await sha256(canonical(core)),
    },
    null,
    2,
  );
  if (new TextEncoder().encode(json).length > BACKUP_LIMIT)
    throw new Error("Резервная копия превышает 25 МБ.");
  return json;
}

export async function readBackup(text: string): Promise<DataSet> {
  if (new TextEncoder().encode(text).length > BACKUP_LIMIT)
    throw new Error("Файл резервной копии должен быть не больше 25 МБ.");
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Error("Файл не содержит корректный JSON.");
  }
  if (
    !input ||
    typeof input !== "object" ||
    !("format" in input) ||
    input.format !== "lab-monitor-backup"
  ) {
    throw new Error("Выберите файл резервной копии Lab Monitor.");
  }
  const version = "schemaVersion" in input ? input.schemaVersion : null;
  if (version !== 1 && version !== 2)
    throw new Error(
      "Версия резервной копии не поддерживается. Текущая база не изменена.",
    );
  const parsed = Envelope.safeParse(input);
  if (!parsed.success)
    throw new Error(
      "Структура файла не соответствует резервной копии Lab Monitor.",
    );
  const {
    data,
    sha256: expected,
    schemaVersion,
    format,
    attachments,
  } = parsed.data;
  if (
    (await sha256(canonical({ data, schemaVersion, format, attachments }))) !==
    expected
  ) {
    throw new Error("Контрольная сумма не совпала. Текущая база не изменена.");
  }
  return version === 1 ? migrateDataV1(data) : validateData(data);
}

export function downloadBackup(json: string) {
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `lab-monitor-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

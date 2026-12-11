import "fake-indexeddb/auto";
import Dexie from "dexie";
import packageMetadata from "../package.json" with { type: "json" };
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyImport,
  initialReview,
  reviewRows,
} from "../src/application/import-review";
import { makeDemo, sample } from "../src/application/examples";
import { collections, emptyData, type DataSet } from "../src/domain/data";
import { exportBackup, readBackup, sha256 } from "../src/infrastructure/backup";
import { LabDatabase } from "../src/infrastructure/database";
import { completeStudyDates } from "../src/application/study-dates";
import { legacyData, storesV1 } from "./fixtures/storage-v1";

const sourceHash = "a".repeat(64);
const draft = (data: DataSet, payload = sample()) =>
  initialReview(payload, data).map((row) => ({
    ...row,
    match: row.match || "new",
    checked: true,
  }));
let db: LabDatabase;

beforeEach(() => {
  db = new LabDatabase(`integration-${crypto.randomUUID()}`);
});
afterEach(async () => {
  await db.delete();
});

describe("IndexedDB v2", () => {
  it("обновляет v1, сохраняя исходные даты и измерения, и позволяет дополнить старое исследование", async () => {
    const legacy = new Dexie(db.name);
    legacy.version(1).stores(storesV1);
    const data = legacyData();
    try {
      await legacy.open();
      for (const key of collections) await legacy.table(key).bulkAdd(data[key]);
    } finally {
      legacy.close();
    }
    const snapshot = await db.snapshot();
    const old = snapshot.data.studies.find(
      (study) => study.collectionDate === null,
    )!;
    expect(db.verno).toBe(2);
    expect(old.dateBasis).toBe("unknown");
    expect(
      snapshot.data.studies.find((study) => study.id !== old.id)?.dateBasis,
    ).toBe("collection");
    expect(snapshot.data.measurements).toEqual(
      expect.arrayContaining(data.measurements),
    );
    await db.change(
      (current) =>
        completeStudyDates(current, old.id, {
          collectionDate: null,
          receivedDate: null,
          registeredDate: "2030-01-14",
        }),
      snapshot.revision,
    );
    const completed = await db.snapshot();
    expect(
      completed.data.studies.find((study) => study.id === old.id),
    ).toMatchObject({
      originalCollectionDate: null,
      collectionDate: "2030-01-14",
      dateBasis: "registered",
    });
    expect(
      completed.data.measurements
        .filter((row) => row.studyId === old.id)
        .map((row) => row.collectedOn),
    ).toEqual(["2030-01-14", "2030-01-14"]);
    expect(completed.data.measurements).toHaveLength(data.measurements.length);
  });

  it("восстанавливает резервную копию v1 без замены её исходных дат", async () => {
    const data = legacyData();
    const body = {
      format: "lab-monitor-backup",
      schemaVersion: 1,
      data,
      attachments: [],
    };
    const canonical = JSON.stringify(body, (_key, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, value[key]]),
          )
        : value,
    );
    const file = JSON.stringify({
      ...body,
      exportedAt: "2030-01-20T01:02:03.000Z",
      appVersion: "0.1.0",
      sha256: await sha256(canonical),
    });
    const restored = await readBackup(file);
    expect(restored.studies.map((study) => study.dateBasis)).toEqual([
      "unknown",
      "collection",
    ]);
    expect(restored.measurements).toEqual(data.measurements);
    expect((await readBackup(await exportBackup(restored))).studies).toEqual(
      [...restored.studies].sort((a, b) => a.id.localeCompare(b.id)),
    );
  });
  it("открывает пустую базу и повторно читает добавленный пакет", async () => {
    expect((await db.snapshot()).data).toEqual(emptyData());
    const payload = sample();
    await db.change((data) =>
      applyImport(data, payload, draft(data), sourceHash, "paste"),
    );
    const reopened = new LabDatabase(db.name);
    try {
      const { data } = await reopened.snapshot();
      expect(data.importBatches).toHaveLength(1);
      expect(data.biomarkers).toHaveLength(2);
      expect(
        data.measurements.find((row) => row.result.sourceRow === 1)?.original
          .value.raw,
      ).toBe("12,3");
    } finally {
      reopened.close();
    }
  });

  it("не записывает часть пакета при ошибке и отвергает устаревший предпросмотр", async () => {
    const initial = await db.snapshot();
    const payload = sample();
    await expect(
      db.change((data) => {
        const rows = draft(data);
        rows[1].checked = false;
        return applyImport(data, payload, rows, sourceHash, "paste");
      }),
    ).rejects.toThrow("Завершите сверку");
    expect(await db.snapshot()).toEqual(initial);
    await db.change((data) =>
      applyImport(data, payload, draft(data), sourceHash, "paste"),
    );
    const live = await db.snapshot();
    await expect(
      db.change(() => emptyData(), initial.revision),
    ).rejects.toThrow("База изменилась");
    expect(await db.snapshot()).toEqual(live);
  });

  it("транзакция откатывает уже выполненную запись при сбое следующей таблицы", async () => {
    const initial = await db.snapshot();
    const measurements = db.table("measurements");
    const failWrite = () => {
      throw new Error("Синтетический сбой записи");
    };
    measurements.hook("creating", failWrite);
    try {
      await expect(
        db.change((data) =>
          applyImport(data, sample(), draft(data), sourceHash, "paste"),
        ),
      ).rejects.toThrow("Синтетический сбой");
    } finally {
      measurements.hook("creating").unsubscribe(failWrite);
    }
    expect(await db.snapshot()).toEqual(initial);
  });

  it("обнаруживает дубли, пропускает их или заменяет с сохранением прошлого источника", async () => {
    const payload = sample();
    await db.change((data) =>
      applyImport(data, payload, draft(data), sourceHash, "paste"),
    );
    const baseline = await db.snapshot();
    const rows = draft(baseline.data);
    const first = reviewRows(baseline.data, payload, rows)[0];
    expect(first.duplicates).toHaveLength(1);
    expect(first.ready).toBe(false);
    rows[0] = {
      ...rows[0],
      duplicateId: first.duplicates[0].id,
      duplicateAction: "replace",
      result: { ...rows[0].result, notes: "Проверенная учебная строка" },
    };
    rows[1] = { ...rows[1], duplicateAction: "skip" };
    await db.change(
      (data) => applyImport(data, payload, rows, sourceHash, "paste"),
      baseline.revision,
    );
    const { data } = await db.snapshot();
    const replacement = data.measurements.find(
      (row) => row.id === rows[0].duplicateId,
    );
    expect(data.measurements).toHaveLength(2);
    expect(replacement?.previous[0].original).toEqual(payload.results[0]);
    expect(replacement?.result.notes).toBe("Проверенная учебная строка");
    expect(replacement?.studyId).not.toBe(replacement?.previous[0].studyId);
  });

  it("передаёт все сущности резервной копией и блокирует повреждённые или неизвестные форматы", async () => {
    const demo = await makeDemo();
    const time = "2030-09-10T01:02:03.000Z";
    const automated = {
      id: crypto.randomUUID(),
      createdAt: time,
      updatedAt: time,
    };
    demo.goals = [
      {
        ...automated,
        biomarkerId: demo.biomarkers[0].id,
        label: "Учебная цель",
        unit: "усл. ед.",
        low: 10,
        high: null,
        validFrom: null,
        validTo: null,
        sourceNote: null,
      },
    ];
    demo.views = [
      {
        ...automated,
        name: "Учебный график",
        markerIds: [demo.biomarkers[0].id],
        from: null,
        to: null,
        showReferences: true,
      },
    ];
    demo.preferences.theme = "dark";
    await db.change(() => demo);
    const baseline = await db.snapshot();
    const file = await exportBackup(baseline.data);
    expect(JSON.parse(file).appVersion).toBe(packageMetadata.version);
    const payload = await readBackup(file);
    expect(payload).toEqual(baseline.data);
    const changed = file.replace("Учебная цель", "Подменённая цель");
    await expect(readBackup(changed)).rejects.toThrow("Контрольная сумма");
    await expect(
      readBackup(file.replace('"schemaVersion": 2,', '"schemaVersion": 9,')),
    ).rejects.toThrow("Версия");
    expect(await db.snapshot()).toEqual(baseline);
    await db.change(() => emptyData(), baseline.revision);
    const cleared = await db.snapshot();
    expect(cleared.data).toEqual(emptyData());
    await db.change(() => payload, cleared.revision);
    expect((await db.snapshot()).data).toEqual(baseline.data);
    expect(await sha256("Учебный текст")).toMatch(/^[a-f0-9]{64}$/);
  });
});

import Dexie, { type Table } from "dexie";
import {
  collections,
  dateBasisFromV1,
  emptyData,
  type DataSet,
  type PreferencesRecord,
  type StudyRecord,
  validateData,
} from "../domain/data";

type State = { key: "state"; revision: string; preferences: PreferencesRecord };
type Collection = (typeof collections)[number];
type Row = DataSet[Collection][number];
export type Snapshot = { data: DataSet; revision: string };

export class LabDatabase extends Dexie {
  state!: Table<State, "state">;

  constructor(name = "lab-monitor-v1") {
    super(name);
    this.version(1).stores({
      state: "key",
      categories: "id,name",
      biomarkers: "id,canonicalNameRu,*synonyms,*categoryIds",
      studies: "id,collectionDate,importBatchId",
      measurements:
        "id,studyId,biomarkerId,collectedOn,[biomarkerId+collectedOn],importBatchId",
      importBatches: "id,createdAt,sourceHash",
      goals: "id,biomarkerId",
      views: "id,updatedAt",
    });
    this.version(2).upgrade(async (transaction) => {
      await transaction
        .table<StudyRecord>("studies")
        .toCollection()
        .modify((study) => {
          study.dateBasis = dateBasisFromV1(study);
        });
    });
  }

  async snapshot(): Promise<Snapshot> {
    return this.transaction("r", this.tables, () => this.read());
  }

  private async read(): Promise<Snapshot> {
    const data = emptyData();
    const state = await this.state.get("state");
    const entries = await Promise.all(
      collections.map(async (key) => [key, await this.table(key).toArray()]),
    );
    Object.assign(data, Object.fromEntries(entries));
    if (state) data.preferences = state.preferences;
    return { data, revision: state?.revision ?? "" };
  }

  async change(
    transform: (data: DataSet) => DataSet,
    expectedRevision?: string,
  ): Promise<void> {
    await this.transaction("rw", this.tables, async () => {
      const { data, revision } = await this.read();
      if (expectedRevision !== undefined && expectedRevision !== revision) {
        throw new Error(
          "База изменилась в другой вкладке. Откройте предпросмотр заново.",
        );
      }
      const next = transform(data);
      if (next === data) return;
      validateData(next);
      for (const key of collections) {
        if (next[key] === data[key]) continue;
        const table = this.table<Row, string>(key);
        const previous = new Map(data[key].map((row) => [row.id, row]));
        const updated = new Set(next[key].map((row) => row.id));
        const deletes = [...previous.keys()].filter((id) => !updated.has(id));
        const puts = next[key].filter((row) => previous.get(row.id) !== row);
        if (deletes.length) await table.bulkDelete(deletes);
        if (puts.length) await table.bulkPut(puts);
      }
      await this.state.put({
        key: "state",
        revision: crypto.randomUUID(),
        preferences: next.preferences,
      });
    });
  }
}

export const db = new LabDatabase();

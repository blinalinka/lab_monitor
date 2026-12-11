import type { DataSet, StudyV1 } from "../../src/domain/data";
import { emptyData } from "../../src/domain/data";
import {
  applyImport,
  initialReview,
} from "../../src/application/import-review";
import { sample } from "../../src/application/examples";

export const storesV1 = {
  state: "key",
  categories: "id,name",
  biomarkers: "id,canonicalNameRu,*synonyms,*categoryIds",
  studies: "id,collectionDate,importBatchId",
  measurements:
    "id,studyId,biomarkerId,collectedOn,[biomarkerId+collectedOn],importBatchId",
  importBatches: "id,createdAt,sourceHash",
  goals: "id,biomarkerId",
  views: "id,updatedAt",
};

export function legacyData(): Omit<DataSet, "studies"> & {
  studies: StudyV1[];
} {
  let data = emptyData();
  for (const index of [0, 1]) {
    const payload = sample(index);
    if (index === 0) payload.study.collectionDate = null;
    const rows = initialReview(payload, data).map((row) => ({
      ...row,
      match: row.match || "new",
      checked: true,
    }));
    data = applyImport(data, payload, rows, "b".repeat(64), "paste");
  }
  const studies = data.studies.map(({ dateBasis, ...study }) => {
    if (dateBasis !== "unknown" && dateBasis !== "collection")
      throw new Error("Invalid v1 fixture");
    return study;
  });
  return { ...data, studies };
}

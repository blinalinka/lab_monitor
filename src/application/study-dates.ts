import type { DataSet } from "../domain/data";
import { dateField } from "../domain/import";
import { resolveTimelineDate } from "../domain/timeline-date";

export function completeStudyDates(
  data: DataSet,
  studyId: string,
  dates: {
    collectionDate: string | null;
    receivedDate: string | null;
    registeredDate: string | null;
  },
): DataSet {
  const study = data.studies.find((row) => row.id === studyId);
  if (!study || study.dateBasis !== "unknown")
    throw new Error("Дата исследования уже изменена. Обновите список.");
  if (
    !Object.values(dates).every(
      (date) => dateField.nullable().safeParse(date).success,
    )
  ) {
    throw new Error("Проверьте даты на бланке.");
  }
  const { collectionDate, receivedDate, registeredDate } = dates;
  const source = { ...study.source, receivedDate, registeredDate };
  const timeline = resolveTimelineDate(collectionDate, source);
  if (!timeline.date) throw new Error("Укажите хотя бы одну дату с бланка.");
  const now = new Date().toISOString();
  return {
    ...data,
    studies: data.studies.map((item) =>
      item.id === studyId
        ? {
            ...item,
            collectionDate: timeline.date,
            dateBasis: timeline.basis,
            source,
            updatedAt: now,
          }
        : item,
    ),
    measurements: data.measurements.map((item) =>
      item.studyId === studyId
        ? {
            ...item,
            collectedOn: timeline.date,
            updatedAt: now,
          }
        : item,
    ),
  };
}

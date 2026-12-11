export const dateBases = [
  "collection",
  "received",
  "registered",
  "unknown",
] as const;
export type DateBasis = (typeof dateBases)[number];

export const dateBasisLabels: Record<DateBasis, string> = {
  collection: "Дата взятия",
  received: "Дата поступления",
  registered: "Дата регистрации",
  unknown: "Дата не указана",
};

type FallbackDates = {
  receivedDate?: string | null;
  registeredDate?: string | null;
};

export function resolveTimelineDate(
  collectionDate: string | null,
  source: FallbackDates,
): { date: string | null; basis: DateBasis } {
  if (collectionDate) return { date: collectionDate, basis: "collection" };
  if (source.receivedDate)
    return { date: source.receivedDate, basis: "received" };
  if (source.registeredDate)
    return { date: source.registeredDate, basis: "registered" };
  return { date: null, basis: "unknown" };
}

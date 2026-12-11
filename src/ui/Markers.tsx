import { useState, type FormEvent } from "react";
import {
  ChartNoAxesCombined,
  FlaskConical,
  Plus,
  Search,
  Settings2,
  Star,
  Trash2,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  showDate,
  sortMeasurements,
  timeline,
  labStatus,
  targetStatus,
} from "../domain/analytics";
import {
  GoalRange,
  SavedView,
  type BiomarkerRecord,
  type DataSet,
  type MeasurementRecord,
  type PreferencesRecord,
} from "../domain/data";
import {
  dateField,
  normalizeName,
  numberFromSource,
  Result,
  type ResultDraft,
} from "../domain/import";
import { db, type Snapshot } from "../infrastructure/database";
import { dateBasisLabels } from "../domain/timeline-date";
import { downloadBackup, exportBackup } from "../infrastructure/backup";
import {
  Badge,
  Button,
  Empty,
  LabBadge,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  kindLabels,
  readableError,
} from "./components";
import { Chart, NoChart } from "./Chart";
import { ResultFields } from "./ImportPage";

const columns: Record<PreferencesRecord["columns"][number], string> = {
  date: "Дата",
  value: "Последнее значение",
  unit: "Единица",
  category: "Категория",
  status: "Референс",
};

export function Markers({ snapshot }: { snapshot: Snapshot }) {
  const { data } = snapshot;
  const [query, setQuery] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [category, setCategory] = useState("");
  const [laboratory, setLaboratory] = useState("");
  const [specimen, setSpecimen] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [showColumns, setShowColumns] = useState(false);
  const [sort, setSort] = useState("name");
  const [error, setError] = useState("");
  const labs = [
    ...new Set(
      data.studies.map((item) => item.source.laboratory).filter(Boolean),
    ),
  ] as string[];
  const samples = [
    ...new Set(
      [
        ...data.studies.map((item) => item.specimen),
        ...data.measurements.map((row) => row.result.specimen),
      ].filter(Boolean),
    ),
  ] as string[];
  const source = new Map(data.studies.map((study) => [study.id, study]));
  const measurements = sortMeasurements(data.measurements).reverse();
  const rows = data.biomarkers
    .flatMap((marker) => {
      if (
        (favorite && !marker.favorite) ||
        (category && !marker.categoryIds.includes(category)) ||
        ![marker.canonicalNameRu, ...marker.synonyms].some((name) =>
          normalizeName(name).includes(normalizeName(query)),
        )
      )
        return [];
      const row = measurements.find(
        (candidate) =>
          candidate.biomarkerId === marker.id &&
          (!laboratory ||
            source.get(candidate.studyId)?.source.laboratory === laboratory) &&
          (!specimen ||
            (candidate.result.specimen ??
              source.get(candidate.studyId)?.specimen) === specimen) &&
          (!from || (candidate.collectedOn && candidate.collectedOn >= from)) &&
          (!to || (candidate.collectedOn && candidate.collectedOn <= to)),
      );
      if (
        (!row && (laboratory || specimen || from || to || status)) ||
        (row && status && labStatus(row) !== status)
      )
        return [];
      return [{ marker, row }];
    })
    .sort((a, b) =>
      sort === "date"
        ? (b.row?.collectedOn ?? "").localeCompare(a.row?.collectedOn ?? "")
        : a.marker.canonicalNameRu.localeCompare(
            b.marker.canonicalNameRu,
            "ru",
          ),
    );

  async function toggleColumn(key: PreferencesRecord["columns"][number]) {
    setError("");
    try {
      await db.change((current) => ({
        ...current,
        preferences: {
          ...current.preferences,
          columns: current.preferences.columns.includes(key)
            ? current.preferences.columns.filter((value) => value !== key)
            : [...current.preferences.columns, key],
        },
      }));
    } catch {
      setError("Не удалось сохранить настройки таблицы.");
    }
  }

  return (
    <>
      <PageHeader
        title="Показатели"
        description="Справочник, последние значения и история измерений."
        actions={
          <LinkButton to="/manual">
            <Plus size={16} /> Добавить измерение
          </LinkButton>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      <Panel
        title="Справочник показателей"
        action={
          <Button
            onClick={() => setShowColumns(!showColumns)}
            aria-expanded={showColumns}
          >
            <Settings2 size={16} /> Колонки
          </Button>
        }
      >
        <div className="filters">
          <label className="search-field">
            <Search size={16} />
            <span className="sr-only">Поиск показателей</span>
            <input
              placeholder="Поиск по названию"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            <span className="sr-only">Категория</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Все категории</option>
              {data.categories.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Референс</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Все статусы</option>
              <option value="within">В пределах</option>
              <option value="above">Выше референса</option>
              <option value="below">Ниже референса</option>
              <option value="unknown">Без оценки</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={favorite}
              onChange={(e) => setFavorite(e.target.checked)}
            />{" "}
            Избранное
          </label>
        </div>
        <details className="filter-details">
          <summary>Дополнительные фильтры и сортировка</summary>
          <div className="filters">
            <label>
              Лаборатория
              <select
                value={laboratory}
                onChange={(e) => setLaboratory(e.target.value)}
              >
                <option value="">Все</option>
                {labs.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              Биоматериал
              <select
                value={specimen}
                onChange={(e) => setSpecimen(e.target.value)}
              >
                <option value="">Все</option>
                {samples.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              С даты
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              По дату
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <label>
              Сортировка
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="name">По названию</option>
                <option value="date">По дате</option>
              </select>
            </label>
          </div>
        </details>
        {showColumns && (
          <div className="inline-options">
            {Object.entries(columns).map(([key, title]) => (
              <label key={key} className="check">
                <input
                  type="checkbox"
                  checked={data.preferences.columns.includes(
                    key as keyof typeof columns,
                  )}
                  onChange={() => toggleColumn(key as keyof typeof columns)}
                />
                {title}
              </label>
            ))}
          </div>
        )}
        {rows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Показатель</th>
                  {data.preferences.columns.map((key) => (
                    <th scope="col" key={key}>
                      {columns[key]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ marker, row }) => (
                  <tr key={marker.id}>
                    <th scope="row">
                      <Link to={`/markers/${marker.id}`}>
                        {marker.canonicalNameRu}
                      </Link>{" "}
                      {marker.favorite && (
                        <span className="favorite-mark" title="В избранном">
                          ★
                        </span>
                      )}
                    </th>
                    {data.preferences.columns.map((key) => (
                      <td key={key}>
                        {key === "date" ? (
                          showDate(row?.collectedOn ?? null)
                        ) : key === "value" ? (
                          (row?.result.value.raw ?? "—")
                        ) : key === "unit" ? (
                          (row?.result.unit ?? marker.canonicalUnit ?? "—")
                        ) : key === "category" ? (
                          data.categories
                            .filter((item) =>
                              marker.categoryIds.includes(item.id),
                            )
                            .map((item) => item.name)
                            .join(", ") || "—"
                        ) : row ? (
                          <LabBadge row={row} />
                        ) : (
                          "—"
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            icon={<Search size={22} />}
            title={
              data.biomarkers.length
                ? "Показатели не найдены"
                : "Справочник пока пуст"
            }
            description={
              data.biomarkers.length
                ? "Попробуйте изменить фильтры или запрос."
                : "Сопоставьте строки во время импорта, чтобы создать первые показатели."
            }
            actions={
              !data.biomarkers.length && (
                <LinkButton to="/import">Открыть импорт</LinkButton>
              )
            }
          />
        )}
      </Panel>
    </>
  );
}

export function MarkerDetail({
  snapshot,
  marker,
}: {
  snapshot: Snapshot;
  marker: BiomarkerRecord;
}) {
  const { data } = snapshot;
  const [period, setPeriod] = useState({ from: "", to: "" });
  const [references, setReferences] = useState(true);
  const [editing, setEditing] = useState<{
    row: MeasurementRecord;
    result: ResultDraft;
  } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { series, history, excluded } = timeline(
    data,
    marker.id,
    period.from,
    period.to,
  );
  const latest = timeline(data, marker.id).history.at(-1);
  const studyById = new Map(data.studies.map((item) => [item.id, item]));
  const latestStudy = latest && studyById.get(latest.studyId);
  const goals = data.goals.filter((goal) => goal.biomarkerId === marker.id);
  const range = synchronizedRange(
    period,
    series.flatMap((entry) => entry.points.map((point) => point.date)),
  );

  async function change(
    action: (current: DataSet) => DataSet,
    success = "",
    revision?: string,
  ) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await db.change(action, revision);
      setMessage(success);
      return true;
    } catch (issue) {
      setError(readableError(issue, "Изменение не сохранено."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveCorrection(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const { row, result } = editing;
    if (
      !Result.safeParse(result).success ||
      (result.value.number !== null && !numberFromSource(result))
    ) {
      setError("Проверьте значение и границы результата.");
      return;
    }
    const done = await change((current) => {
      const live = current.measurements.find((item) => item.id === row.id);
      if (!live || live.updatedAt !== row.updatedAt)
        throw new Error(
          "Измерение изменилось. Откройте редактирование заново.",
        );
      return {
        ...current,
        measurements: current.measurements.map((item) =>
          item.id !== row.id
            ? item
            : {
                ...item,
                result,
                updatedAt: new Date().toISOString(),
                previous: [
                  ...item.previous,
                  {
                    original: item.original,
                    result: item.result,
                    studyId: item.studyId,
                    importBatchId: item.importBatchId,
                    biomarkerId: item.biomarkerId,
                    updatedAt: item.updatedAt,
                  },
                ],
              },
        ),
      };
    }, "Результат сохранён. Источник остался в истории.");
    if (done) setEditing(null);
  }

  async function remove(row: MeasurementRecord) {
    try {
      downloadBackup(await exportBackup(snapshot.data));
    } catch {
      setError("Не удалось создать копию. Измерение сохранено.");
      return;
    }
    const done = await change(
      (current) => ({
        ...current,
        measurements: current.measurements.filter((item) => item.id !== row.id),
      }),
      "Измерение удалено. Скачана резервная копия.",
      snapshot.revision,
    );
    if (done) {
      setRemoving(null);
      setEditing(null);
    }
  }

  return (
    <>
      <PageHeader
        title={marker.canonicalNameRu}
        description={[
          marker.canonicalUnit,
          marker.specimenType,
          kindLabels[marker.resultKind],
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <LinkButton to="/markers">Все показатели</LinkButton>
            <Button
              aria-pressed={marker.favorite}
              onClick={() =>
                change((current) => ({
                  ...current,
                  biomarkers: current.biomarkers.map((row) =>
                    row.id === marker.id
                      ? {
                          ...row,
                          favorite: !row.favorite,
                          updatedAt: new Date().toISOString(),
                        }
                      : row,
                  ),
                }))
              }
            >
              <Star size={16} />
              {marker.favorite ? "В избранном" : "В избранное"}
            </Button>
          </>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      {latest && (
        <Panel title="Последнее измерение" action={<LabBadge row={latest} />}>
          <div className="marker-number">
            {latest.result.value.raw} <span>{latest.result.unit}</span>
          </div>
          <p className="muted">
            {showDate(latest.collectedOn)} ·{" "}
            {latestStudy &&
              latestStudy.dateBasis !== "unknown" &&
              `${dateBasisLabels[latestStudy.dateBasis].toLocaleLowerCase("ru")} · `}
            {latestStudy?.source.laboratory ?? "Лаборатория не указана"}
          </p>
          {goals.map((goal) => {
            const status = targetStatus(latest, goal);
            return (
              <p key={goal.id}>
                {goal.label}{" "}
                <Badge
                  tone={
                    status === "within"
                      ? "good"
                      : status === "outside"
                        ? "attention"
                        : "neutral"
                  }
                >
                  {status === "within"
                    ? "В пределах личной цели"
                    : status === "outside"
                      ? "Вне личной цели"
                      : "Цель не оценивается"}
                </Badge>
              </p>
            );
          })}
        </Panel>
      )}
      <Panel
        title="Динамика"
        description="Статистика по фактическим измерениям за выбранный период."
      >
        <PeriodFields
          period={period}
          setPeriod={setPeriod}
          references={references}
          setReferences={setReferences}
        />
        {series.length > 1 && (
          <Notice>
            Единицы, методы или биоматериалы различаются. Для сопоставимых групп
            построены отдельные графики.
          </Notice>
        )}
        {series.length ? (
          series.map((entry, index) => (
            <Chart
              key={entry.key}
              title={marker.canonicalNameRu}
              series={entry}
              variant={index}
              range={range}
              goals={goals}
              showReferences={references}
            />
          ))
        ) : (
          <NoChart />
        )}
        {excluded.length > 0 && (
          <p className="muted">
            В истории есть результаты без числовой точки: {excluded.length}.
            Качественные значения и значения с границей показаны текстом.
          </p>
        )}
      </Panel>
      <Panel title="История измерений" action={<Badge>{history.length}</Badge>}>
        {history.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Дата исследования</th>
                  <th scope="col">Результат</th>
                  <th scope="col">Референс</th>
                  <th scope="col">Лаборатория</th>
                  <th scope="col">Действия</th>
                </tr>
              </thead>
              <tbody>
                {[...history].reverse().map((row) => (
                  <tr key={row.id}>
                    <td>
                      {showDate(row.collectedOn)}
                      {row.collectedOn && (
                        <div className="muted">
                          {
                            dateBasisLabels[
                              studyById.get(row.studyId)?.dateBasis ?? "unknown"
                            ]
                          }
                        </div>
                      )}
                    </td>
                    <td className="number">
                      <strong>{row.result.value.raw}</strong> {row.result.unit}
                      <div className="muted">{row.result.method}</div>
                    </td>
                    <td>
                      {row.result.reference.raw ?? "—"} <LabBadge row={row} />
                    </td>
                    <td>
                      {studyById.get(row.studyId)?.source.laboratory ?? "—"}
                    </td>
                    <td>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setEditing({ row, result: row.result });
                          setRemoving(null);
                        }}
                      >
                        Открыть
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Измерений за этот период нет"
            description="Выберите другой период или добавьте результат."
          />
        )}
      </Panel>
      {editing && (
        <Panel
          title="Измерение"
          description={showDate(editing.row.collectedOn)}
          action={
            <Button
              onClick={() => {
                setEditing(null);
                setRemoving(null);
              }}
            >
              Закрыть
            </Button>
          }
        >
          <p className="muted">
            Из источника: {editing.row.original.name} ·{" "}
            {editing.row.original.value.raw} {editing.row.original.unit} ·{" "}
            {editing.row.original.reference.raw || "Референс не указан"}
          </p>
          {editing.row.previous.length > 0 && (
            <details>
              <summary>
                Предыдущие версии ({editing.row.previous.length})
              </summary>
              <ul>
                {editing.row.previous.map((version, index) => (
                  <li key={index}>
                    {version.result.name} · {version.result.value.raw}{" "}
                    {version.result.unit}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <form className="stack" onSubmit={saveCorrection}>
            <ResultFields
              value={editing.result}
              onChange={(result) => setEditing({ ...editing, result })}
            />
            <div className="actions">
              <Button type="submit" variant="primary" disabled={busy}>
                Сохранить исправление
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => setRemoving(editing.row.id)}
              >
                <Trash2 size={16} /> Удалить
              </Button>
            </div>
          </form>
          {removing === editing.row.id && (
            <Notice tone="warning">
              <p>
                Измерение и его версии будут удалены после скачивания резервной
                копии.
              </p>
              <div className="actions">
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => remove(editing.row)}
                >
                  Скачать копию и удалить
                </Button>
                <Button onClick={() => setRemoving(null)}>Отменить</Button>
              </div>
            </Notice>
          )}
        </Panel>
      )}
      <GoalForm marker={marker} goals={goals} onSave={change} busy={busy} />
    </>
  );
}

function GoalForm({
  marker,
  goals,
  onSave,
  busy,
}: {
  marker: BiomarkerRecord;
  goals: DataSet["goals"];
  busy: boolean;
  onSave: (
    action: (current: DataSet) => DataSet,
    message?: string,
  ) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const time = new Date().toISOString();
    const result = GoalRange.safeParse({
      id: crypto.randomUUID(),
      createdAt: time,
      updatedAt: time,
      biomarkerId: marker.id,
      label: field("name"),
      unit: field("unit"),
      low: field("low") ? Number(field("low")) : null,
      high: field("high") ? Number(field("high")) : null,
      validFrom: field("from") || null,
      validTo: field("to") || null,
      sourceNote: field("source") || null,
    });
    setError(!result.success);
    if (
      result.success &&
      (await onSave(
        (current) => ({ ...current, goals: [...current.goals, result.data] }),
        "Личная цель сохранена.",
      ))
    )
      setOpen(false);
  }
  return (
    <Panel
      title="Личные цели"
      description="Диапазоны, которые вы указываете самостоятельно."
      action={
        <Button onClick={() => setOpen(!open)} aria-expanded={open}>
          <Plus size={16} /> Добавить цель
        </Button>
      }
    >
      {goals.length ? (
        <ul className="goal-list">
          {goals.map((item) => (
            <li key={item.id}>
              <strong>{item.label}</strong> ·{" "}
              {item.low !== null ? `от ${item.low}` : ""}{" "}
              {item.high !== null ? `до ${item.high}` : ""} {item.unit}
              {item.sourceNote ? ` · ${item.sourceNote}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Цели ещё не заданы.</p>
      )}
      {open && (
        <form className="stack" onSubmit={add}>
          {error && (
            <Notice tone="error">
              Укажите хотя бы одну границу и проверьте срок действия.
            </Notice>
          )}
          <div className="field-grid">
            <label>
              Название цели
              <input name="name" required maxLength={512} />
            </label>
            <label>
              Единица цели
              <input
                name="unit"
                defaultValue={marker.canonicalUnit ?? ""}
                required
                maxLength={512}
              />
            </label>
            <label>
              Не ниже
              <input type="number" step="any" name="low" />
            </label>
            <label>
              Не выше
              <input type="number" step="any" name="high" />
            </label>
            <label>
              Действует с<input type="date" name="from" />
            </label>
            <label>
              Действует по
              <input type="date" name="to" />
            </label>
            <label className="full">
              Источник цели
              <input name="source" maxLength={4000} />
            </label>
          </div>
          <div className="actions">
            <Button type="submit" variant="primary" disabled={busy}>
              Сохранить цель
            </Button>
            <Button onClick={() => setOpen(false)}>Отменить</Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

type Period = { from: string; to: string };
function PeriodFields({
  period,
  setPeriod,
  references,
  setReferences,
}: {
  period: Period;
  setPeriod: (period: Period) => void;
  references: boolean;
  setReferences: (value: boolean) => void;
}) {
  return (
    <div className="filters period-fields">
      <label>
        С даты
        <input
          type="date"
          max={period.to || undefined}
          value={period.from}
          onChange={(e) => setPeriod({ ...period, from: e.target.value })}
        />
      </label>
      <label>
        По дату
        <input
          type="date"
          min={period.from || undefined}
          value={period.to}
          onChange={(e) => setPeriod({ ...period, to: e.target.value })}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={references}
          onChange={(e) => setReferences(e.target.checked)}
        />{" "}
        Референсы бланков
      </label>
      {(period.from || period.to) && (
        <Button variant="ghost" onClick={() => setPeriod({ from: "", to: "" })}>
          Сбросить период
        </Button>
      )}
      {period.from && period.to && period.from > period.to && (
        <Notice tone="error">Начало периода позже окончания.</Notice>
      )}
    </div>
  );
}

function synchronizedRange(
  period: Period,
  dates: string[],
): [string, string] | undefined {
  if (!dates.length) return undefined;
  const sorted = [...dates].sort();
  const from = period.from || sorted[0];
  const to = period.to || sorted[sorted.length - 1];
  return from < to ? [from, to] : undefined;
}

export function Dynamics({ data }: { data: DataSet }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [period, setPeriod] = useState<Period>({ from: "", to: "" });
  const [references, setReferences] = useState(true);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const markers = data.biomarkers.filter((marker) =>
    selected.includes(marker.id),
  );
  const series = markers.map((marker) => ({
    marker,
    ...timeline(data, marker.id, period.from, period.to),
  }));
  const range = synchronizedRange(
    period,
    series.flatMap((study) =>
      study.series.flatMap((entry) => entry.points.map((point) => point.date)),
    ),
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    setError("");
    const time = new Date().toISOString();
    const view = SavedView.safeParse({
      id: crypto.randomUUID(),
      createdAt: time,
      updatedAt: time,
      name: name.trim(),
      markerIds: selected,
      from: period.from || null,
      to: period.to || null,
      showReferences: references,
    });
    if (!view.success) {
      setError("Проверьте название, период и список показателей.");
      return;
    }
    try {
      await db.change((previous) => ({
        ...previous,
        views: [...previous.views, view.data],
      }));
      setName("");
      setMessage("Представление сохранено.");
    } catch {
      setError("Не удалось сохранить представление.");
    }
  }

  return (
    <>
      <PageHeader
        title="Динамика"
        description="Сопоставляйте показатели на общей шкале времени."
      />
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      <Panel title="Настройки графиков">
        {data.biomarkers.length ? (
          <fieldset className="inline-options">
            <legend>Показатели · до 12</legend>
            {data.biomarkers.map((marker) => (
              <label key={marker.id} className="check">
                <input
                  type="checkbox"
                  checked={selected.includes(marker.id)}
                  disabled={
                    selected.length >= 12 && !selected.includes(marker.id)
                  }
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, marker.id]
                        : selected.filter((item) => item !== marker.id),
                    )
                  }
                />
                {marker.canonicalNameRu}
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="muted">
            Добавьте показатели через импорт или ручной ввод.
          </p>
        )}
        <PeriodFields
          period={period}
          setPeriod={setPeriod}
          references={references}
          setReferences={setReferences}
        />
        {data.views.length > 0 && (
          <label className="short-field">
            Сохранённые представления
            <select
              defaultValue=""
              onChange={(e) => {
                const view = data.views.find(
                  (item) => item.id === e.target.value,
                );
                if (view) {
                  setSelected(view.markerIds);
                  setPeriod({ from: view.from ?? "", to: view.to ?? "" });
                  setReferences(view.showReferences);
                }
              }}
            >
              <option value="">Открыть представление</option>
              {data.views.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {selected.length > 0 && (
          <form className="filters" onSubmit={save}>
            <label>
              Название представления
              <input
                required
                maxLength={512}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <Button
              type="submit"
              disabled={
                !!(
                  (period.from && !dateField.safeParse(period.from).success) ||
                  (period.to && !dateField.safeParse(period.to).success)
                )
              }
            >
              Сохранить представление
            </Button>
          </form>
        )}
      </Panel>
      {series.length ? (
        series.map(({ marker, series: groups, excluded }, index) => (
          <Panel
            key={marker.id}
            title={marker.canonicalNameRu}
            action={
              <Link to={`/markers/${marker.id}`}>История показателя</Link>
            }
          >
            {groups.length > 1 && (
              <Notice>
                Несопоставимые измерения показаны в отдельных сериях.
              </Notice>
            )}
            {groups.length ? (
              groups.map((group, i) => (
                <Chart
                  series={group}
                  key={group.key}
                  title={marker.canonicalNameRu}
                  showReferences={references}
                  goals={data.goals.filter(
                    (goal) => goal.biomarkerId === marker.id,
                  )}
                  variant={index + i}
                  range={range}
                />
              ))
            ) : (
              <NoChart />
            )}
            {excluded.length > 0 && (
              <p className="muted">
                Результатов без точки на графике: {excluded.length}. Они
                доступны в истории показателя.
              </p>
            )}
          </Panel>
        ))
      ) : (
        <Panel>
          <Empty
            icon={<ChartNoAxesCombined size={22} />}
            title="Выберите показатели"
            description="Для каждого показателя откроются измерения за выбранный период."
            actions={
              !data.biomarkers.length && (
                <LinkButton to="/import">
                  <FlaskConical size={16} /> Открыть импорт
                </LinkButton>
              )
            }
          />
        </Panel>
      )}
    </>
  );
}

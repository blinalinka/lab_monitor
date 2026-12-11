import {
  Activity,
  Archive,
  Beaker,
  CalendarDays,
  ChartNoAxesCombined,
  Database,
  FlaskConical,
  Plus,
  Search,
  Upload,
  WandSparkles,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { makeDemo } from "../application/examples";
import { completeStudyDates } from "../application/study-dates";
import { showDate, sortMeasurements, timeline } from "../domain/analytics";
import { collections } from "../domain/data";
import { dateBasisLabels } from "../domain/timeline-date";
import { db, type Snapshot } from "../infrastructure/database";
import { Chart, NoChart } from "./Chart";
import {
  Badge,
  Button,
  Empty,
  LabBadge,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  readableError,
} from "./components";

export function Overview({ snapshot }: { snapshot: Snapshot }) {
  const { data } = snapshot;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const clean = collections.every((key) => !data[key].length);
  const latest = sortMeasurements(data.measurements).reverse();
  const recentStudies = [...data.studies].sort(
    (a, b) =>
      (b.collectionDate ?? "").localeCompare(a.collectionDate ?? "") ||
      b.createdAt.localeCompare(a.createdAt),
  );
  const favorites = data.biomarkers.filter((marker) => marker.favorite);
  const markers = [...(favorites.length ? favorites : data.biomarkers)]
    .sort((a, b) => a.canonicalNameRu.localeCompare(b.canonicalNameRu, "ru"))
    .slice(0, 3);
  const chartMarker = markers.find(
    (marker) => timeline(data, marker.id).series.length,
  );
  const graph = chartMarker && timeline(data, chartMarker.id).series[0];

  async function loadDemo() {
    setBusy(true);
    setError("");
    try {
      const demo = await makeDemo();
      await db.change(
        (current) => ({ ...demo, preferences: current.preferences }),
        snapshot.revision,
      );
    } catch (issue) {
      setError(
        readableError(issue, "Загрузить синтетический пример не удалось."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Обзор"
        description="История анализов и динамика показателей в одном месте."
        actions={
          <LinkButton to="/manual">
            <Plus size={16} /> Добавить вручную
          </LinkButton>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {clean && (
        <section className="welcome panel">
          <div className="welcome-content">
            <div className="welcome-mark">
              <Activity size={25} aria-hidden="true" />
            </div>
            <h2>Добавьте первое исследование</h2>
            <p>
              Импортируйте JSON из ChatGPT, сверьте значения и откройте график.
              Начать можно с синтетического примера.
            </p>
            <div className="actions">
              <LinkButton to="/import" primary>
                <Upload size={16} /> Импортировать JSON
              </LinkButton>
              <Button onClick={loadDemo} disabled={busy}>
                <WandSparkles size={16} />{" "}
                {busy ? "Загрузка…" : "Загрузить демо-данные"}
              </Button>
            </div>
          </div>
          <div className="welcome-side">
            <Database size={20} aria-hidden="true" />
            <h3>Данные в этом браузере</h3>
            <p>
              Скачивайте резервные копии, чтобы сохранить историю при смене
              браузера или устройства.
            </p>
            <Link to="/backup">Открыть резервные копии</Link>
          </div>
        </section>
      )}
      <div className="summary-grid" aria-label="Сводка">
        <Summary
          label="Показатели"
          value={data.biomarkers.length}
          icon={<Activity size={17} />}
        />
        <Summary
          label="Исследования"
          value={data.studies.length}
          icon={<FlaskConical size={17} />}
        />
        <Summary
          label="Измерения"
          value={data.measurements.length}
          icon={<ChartNoAxesCombined size={17} />}
        />
        <Summary
          label="Последнее исследование"
          value={
            recentStudies[0]?.collectionDate
              ? showDate(recentStudies[0].collectionDate)
              : "—"
          }
          icon={<CalendarDays size={17} />}
        />
      </div>
      {!clean && (
        <>
          <div className="section-title">
            <h2>{favorites.length ? "Избранные показатели" : "Показатели"}</h2>
            <Link to="/markers">Все показатели</Link>
          </div>
          <div className="marker-cards">
            {markers.map((marker) => {
              const row = latest.find(
                (record) => record.biomarkerId === marker.id,
              );
              return (
                <Link
                  className="panel marker-card"
                  key={marker.id}
                  to={`/markers/${marker.id}`}
                >
                  <div className="marker-card-head">
                    <h3>{marker.canonicalNameRu}</h3>
                    <Activity size={16} aria-hidden="true" />
                  </div>
                  <div className="marker-number">
                    {row?.result.value.raw ?? "—"}{" "}
                    <span>{row?.result.unit ?? marker.canonicalUnit}</span>
                  </div>
                  <div className="marker-card-foot">
                    <span className="muted">
                      {row ? showDate(row.collectedOn) : "Нет измерений"}
                    </span>
                    {row && <LabBadge row={row} />}
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
      <div className="overview-grid">
        <Panel
          title={
            chartMarker
              ? `Динамика · ${chartMarker.canonicalNameRu}`
              : "Динамика показателей"
          }
          description="Измерения по датам исследований"
          action={<Link to="/dynamics">Открыть динамику</Link>}
        >
          {graph && chartMarker ? (
            <Chart title={chartMarker.canonicalNameRu} series={graph} compact />
          ) : (
            <NoChart />
          )}
        </Panel>
        <Panel
          title="Последние исследования"
          description="Журнал импортов и ручных записей"
          action={<Link to="/studies">Все</Link>}
        >
          {recentStudies.length > 0 ? (
            <ul className="study-list">
              {recentStudies.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <span className="list-icon">
                    <Beaker size={17} />
                  </span>
                  <div>
                    <Link to={`/studies#${item.id}`}>
                      {item.title || "Исследование"}
                    </Link>
                    <span className="muted">
                      {item.source.laboratory || "Лаборатория не указана"}
                    </span>
                  </div>
                  <time>{showDate(item.collectionDate)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              icon={<FlaskConical size={22} />}
              title="Здесь появится история"
              description="Импортированные и добавленные вручную исследования будут видны в этом списке."
            />
          )}
        </Panel>
      </div>
      <div className="quick-links">
        <Link to="/markers">
          <Search size={16} /> Найти показатель
        </Link>
        <Link to="/backup">
          <Archive size={16} /> Резервные копии
        </Link>
      </div>
    </>
  );
}

function Summary({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
}) {
  return (
    <div className="panel summary-card">
      <span>{label}</span>
      <div className="summary-value">{value}</div>
      <span className="summary-icon" aria-hidden="true">
        {icon}
      </span>
    </div>
  );
}

export function Studies({ snapshot }: { snapshot: Snapshot }) {
  const { data } = snapshot;
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const { hash } = useLocation();
  const studies = [...data.studies]
    .filter((study) =>
      [study.title, study.source.laboratory, study.collectionDate]
        .join(" ")
        .toLocaleLowerCase("ru")
        .includes(query.toLocaleLowerCase("ru").trim()),
    )
    .sort((a, b) =>
      (b.collectionDate ?? "").localeCompare(a.collectionDate ?? ""),
    );

  async function saveDates(event: FormEvent<HTMLFormElement>, studyId: string) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    const form = new FormData(event.currentTarget);
    const date = (field: string) => String(form.get(field) ?? "") || null;
    try {
      await db.change(
        (current) =>
          completeStudyDates(current, studyId, {
            collectionDate: date("collection"),
            receivedDate: date("received"),
            registeredDate: date("registered"),
          }),
        snapshot.revision,
      );
      setEditing(null);
      setSaved(true);
    } catch (issue) {
      setError(readableError(issue, "Не удалось сохранить дату исследования."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Исследования"
        description="Бланки, источники и связанные результаты."
        actions={
          <LinkButton to="/manual">
            <Plus size={16} /> Ручной ввод
          </LinkButton>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {saved && <Notice tone="success">Дата исследования сохранена.</Notice>}
      <Panel
        title="История исследований"
        action={<Badge>{studies.length}</Badge>}
      >
        <label className="search-field">
          <Search size={16} />
          <span className="sr-only">Поиск исследований</span>
          <input
            placeholder="Название, лаборатория или дата"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {!studies.length ? (
          <Empty
            icon={<FlaskConical size={21} />}
            title={query ? "Исследования не найдены" : "Исследований пока нет"}
            description={
              query
                ? "Измените поисковый запрос."
                : "Добавьте данные из JSON или заполните форму ручного ввода."
            }
            actions={
              !query && <LinkButton to="/import">Открыть импорт</LinkButton>
            }
          />
        ) : (
          <div className="study-details-list">
            {studies.map((study) => {
              const rows = data.measurements.filter(
                (row) => row.studyId === study.id,
              );
              return (
                <details
                  key={study.id}
                  id={study.id}
                  open={hash === `#${study.id}` || undefined}
                >
                  <summary>
                    <span className="list-icon">
                      <FlaskConical size={17} />
                    </span>
                    <span>
                      <strong>{study.title || "Исследование"}</strong>
                      <span className="muted">
                        {study.source.laboratory || "Лаборатория не указана"} ·{" "}
                        {study.collectionDate
                          ? `${showDate(study.collectionDate)} · ${dateBasisLabels[study.dateBasis].toLocaleLowerCase("ru")}`
                          : dateBasisLabels.unknown}
                      </span>
                    </span>
                    <Badge>{rows.length} результатов</Badge>
                  </summary>
                  {!study.collectionDate &&
                    (editing === study.id ? (
                      <form
                        className="filters"
                        onSubmit={(event) => saveDates(event, study.id)}
                      >
                        <label>
                          Дата взятия
                          <input name="collection" type="date" />
                        </label>
                        <label>
                          Дата поступления
                          <input name="received" type="date" />
                        </label>
                        <label>
                          Дата регистрации
                          <input name="registered" type="date" />
                        </label>
                        <Button type="submit" variant="primary" disabled={busy}>
                          Сохранить дату
                        </Button>
                        <Button
                          disabled={busy}
                          onClick={() => setEditing(null)}
                        >
                          Отмена
                        </Button>
                      </form>
                    ) : (
                      <Button
                        onClick={() => {
                          setEditing(study.id);
                          setError("");
                          setSaved(false);
                        }}
                      >
                        Добавить дату
                      </Button>
                    ))}
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Показатель</th>
                          <th scope="col">Результат</th>
                          <th scope="col">Референс</th>
                          <th scope="col">Статус</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.id}>
                            <th scope="row">
                              {row.biomarkerId ? (
                                <Link to={`/markers/${row.biomarkerId}`}>
                                  {row.result.name}
                                </Link>
                              ) : (
                                row.result.name
                              )}
                            </th>
                            <td>
                              {row.result.value.raw} {row.result.unit}
                            </td>
                            <td>{row.result.reference.raw ?? "—"}</td>
                            <td>
                              {row.biomarkerId ? (
                                <LabBadge row={row} />
                              ) : (
                                <Badge tone="attention">
                                  Без сопоставления
                                </Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </Panel>
    </>
  );
}

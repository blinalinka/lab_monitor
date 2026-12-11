import { useState, type ChangeEvent } from "react";
import {
  Archive,
  Download,
  FileUp,
  HardDrive,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { collections, emptyData, type DataSet } from "../domain/data";
import {
  BACKUP_LIMIT,
  downloadBackup,
  exportBackup,
  readBackup,
} from "../infrastructure/backup";
import { db, type Snapshot } from "../infrastructure/database";
import {
  Badge,
  Button,
  Notice,
  PageHeader,
  Panel,
  readableError,
} from "./components";

const typeNames = {
  categories: "Категории",
  biomarkers: "Показатели",
  studies: "Исследования",
  measurements: "Измерения",
  importBatches: "История импорта",
  goals: "Личные цели",
  views: "Представления",
};

function plan(current: DataSet, candidate: DataSet) {
  return collections.map((key) => {
    const old = new Map(
      current[key].map((row) => [row.id, JSON.stringify(row)]),
    );
    const incoming = new Set(candidate[key].map((row) => row.id));
    return {
      label: typeNames[key],
      count: candidate[key].length,
      add: candidate[key].filter((row) => !old.has(row.id)).length,
      update: candidate[key].filter(
        (row) => old.has(row.id) && old.get(row.id) !== JSON.stringify(row),
      ).length,
      remove: current[key].filter((row) => !incoming.has(row.id)).length,
    };
  });
}

export function BackupPage({ snapshot }: { snapshot: Snapshot }) {
  const [preview, setPreview] = useState<{
    candidate: DataSet;
    base: Snapshot;
  } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [wipe, setWipe] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const hasData = collections.some((key) => snapshot.data[key].length > 0);

  async function run(task: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await task();
    } catch (issue) {
      setError(readableError(issue, fallback));
    } finally {
      setBusy(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setPreview(null);
    setConfirmed(false);
    if (!file) return;
    void run(async () => {
      if (file.size > BACKUP_LIMIT)
        throw new Error("Файл резервной копии должен быть не больше 25 МБ.");
      const candidate = await readBackup(await file.text());
      const base = await db.snapshot();
      setPreview({ candidate, base });
    }, "Файл не удалось прочитать. Текущая база сохранена.");
  }

  function restore() {
    if (!preview || !confirmed) return;
    void run(async () => {
      if (collections.some((key) => preview.base.data[key].length))
        downloadBackup(await exportBackup(preview.base.data));
      await db.change(() => preview.candidate, preview.base.revision);
      setPreview(null);
      setConfirmed(false);
      setMessage(
        `Копия восстановлена. Измерений: ${preview.candidate.measurements.length}.`,
      );
    }, "Восстановить не удалось. Текущая база сохранена.");
  }

  function clear() {
    if (phrase !== "УДАЛИТЬ") return;
    void run(async () => {
      downloadBackup(await exportBackup(snapshot.data));
      await db.change(() => emptyData(), snapshot.revision);
      setWipe(false);
      setPhrase("");
      setPreview(null);
      setMessage("Локальные данные очищены. Скачана резервная копия.");
    }, "Удалить данные не удалось.");
  }

  return (
    <>
      <PageHeader
        title="Резервные копии"
        description="Скачайте всю историю или перенесите её в другой браузер."
      />
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      <div className="two-up">
        <Panel
          title="Скачать копию"
          description="Версионированный файл JSON"
          action={<Archive size={19} className="muted" />}
        >
          <p>
            Показатели, измерения, исследования, цели и настройки сохраняются в
            одном файле.
          </p>
          <dl className="stats compact-stats">
            <div>
              <dt>Показатели</dt>
              <dd>{snapshot.data.biomarkers.length}</dd>
            </div>
            <div>
              <dt>Исследования</dt>
              <dd>{snapshot.data.studies.length}</dd>
            </div>
            <div>
              <dt>Измерения</dt>
              <dd>{snapshot.data.measurements.length}</dd>
            </div>
          </dl>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { data } = await db.snapshot();
                downloadBackup(await exportBackup(data));
                setMessage("Копия подготовлена к скачиванию.");
              }, "Не удалось создать копию.")
            }
          >
            <Download size={16} /> Скачать резервную копию
          </Button>
        </Panel>
        <Panel
          title="Восстановить из файла"
          description="Проверка формата и целостности"
          action={<FileUp size={19} className="muted" />}
        >
          <p>
            Выберите копию Lab Monitor. Приложение покажет изменения в базе до
            того, как вы их подтвердите.
          </p>
          <label className="file-input">
            Файл резервной копии
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={chooseFile}
            />
          </label>
        </Panel>
      </div>
      {preview && (
        <Panel
          title="Предпросмотр восстановления"
          action={
            <Badge tone="good">
              <ShieldCheck size={14} /> Контрольная сумма в порядке
            </Badge>
          }
        >
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Данные</th>
                  <th scope="col">Всего в копии</th>
                  <th scope="col">Добавить</th>
                  <th scope="col">Обновить</th>
                  <th scope="col">Удалить</th>
                </tr>
              </thead>
              <tbody>
                {plan(preview.base.data, preview.candidate).map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.count}</td>
                    <td>{row.add}</td>
                    <td>{row.update}</td>
                    <td>{row.remove}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">
            Настройки также будут заменены. Если база содержит записи, перед
            заменой скачается её копия.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              disabled={busy}
            />{" "}
            Подтверждаю замену локальной базы
          </label>
          <div className="actions">
            <Button
              variant="primary"
              disabled={!confirmed || busy}
              onClick={restore}
            >
              Восстановить копию
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setConfirmed(false);
              }}
            >
              Отменить
            </Button>
          </div>
        </Panel>
      )}
      <Notice>
        <HardDrive size={14} aria-hidden="true" /> Файл копии не зашифрован.
        Храните его в защищённом месте. Очистка данных браузера удаляет
        локальную историю.
      </Notice>
      <Panel
        title="Очистить локальную базу"
        description="Удаляет записи и настройки в этом профиле браузера."
      >
        {!wipe ? (
          <Button
            variant="danger"
            disabled={!hasData || busy}
            onClick={() => setWipe(true)}
          >
            <Trash2 size={16} /> Очистить данные
          </Button>
        ) : (
          <>
            <label className="short-field">
              Введите УДАЛИТЬ для подтверждения
              <input
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                autoComplete="off"
              />
            </label>
            <div className="actions">
              <Button
                variant="danger"
                disabled={phrase !== "УДАЛИТЬ" || busy}
                onClick={clear}
              >
                Скачать копию и очистить
              </Button>
              <Button
                onClick={() => {
                  setWipe(false);
                  setPhrase("");
                }}
                disabled={busy}
              >
                Отменить
              </Button>
            </div>
          </>
        )}
      </Panel>
    </>
  );
}

import { useMemo, useState, type FormEvent } from "react";
import {
  ClipboardCheck,
  FileJson2,
  Pencil,
  Plus,
  ScanLine,
} from "lucide-react";
import {
  applyImport,
  initialReview,
  markerCompatible,
  reviewRows,
  type ReviewRow,
} from "../application/import-review";
import { sample } from "../application/examples";
import {
  parseDecimal,
  numberFromSource,
  parseImport,
  resultKinds,
  type Payload,
  type ResultDraft,
} from "../domain/import";
import { showDate } from "../domain/analytics";
import { sha256 } from "../infrastructure/backup";
import { db, type Snapshot } from "../infrastructure/database";
import {
  Badge,
  Button,
  Notice,
  PageHeader,
  Panel,
  kindLabels,
  readableError,
} from "./components";
import importDocumentation from "../../IMPORT_SCHEMA.md?raw";
import { dateBasisLabels, resolveTimelineDate } from "../domain/timeline-date";

const extractionPrompt =
  importDocumentation.match(/```text\n([\s\S]*?)\n```/)?.[1] ?? "";

export const blankResult: ResultDraft = {
  sourceRow: 1,
  name: "",
  value: { kind: "numeric", raw: "", number: null, text: null, operator: null },
  unit: null,
  method: null,
  specimen: null,
  flags: [],
  confidence: "high",
  notes: null,
  reference: { raw: null, low: null, high: null, text: null },
};

function valueFor(
  kind: ResultDraft["value"]["kind"],
  raw: string,
): ResultDraft["value"] {
  if (kind === "qualitative" || kind === "text")
    return { kind, raw, number: null, operator: null, text: raw };
  let numeric = raw.trim().replace(/^≤/, "<=").replace(/^≥/, ">=");
  let operator: ResultDraft["value"]["operator"] = null;
  if (kind === "bounded") {
    const prefix = numeric.match(/^(<=|>=|<|>)/)?.[0] as
      ResultDraft["value"]["operator"] | undefined;
    if (prefix) {
      operator = prefix;
      numeric = numeric.slice(prefix.length);
    }
  }
  return {
    kind,
    raw,
    operator,
    number: parseDecimal(numeric)?.toNumber() ?? null,
    text: null,
  };
}

export function ResultFields({
  value,
  onChange,
  numbered = false,
}: {
  value: ResultDraft;
  onChange: (value: ResultDraft) => void;
  numbered?: boolean;
}) {
  const suffix = numbered ? `, строка ${value.sourceRow}` : "";
  const set = <K extends keyof ResultDraft>(key: K, field: ResultDraft[K]) =>
    onChange({ ...value, [key]: field });
  const reference = (key: "low" | "high", raw: string) => {
    const parsed = raw === "" ? null : Number(raw);
    set("reference", { ...value.reference, [key]: parsed });
  };
  return (
    <div className="field-grid">
      <label>
        Название{suffix}
        <input
          value={value.name}
          maxLength={512}
          required
          onChange={(e) => set("name", e.target.value)}
        />
      </label>
      <label>
        Тип результата
        <select
          value={value.value.kind}
          onChange={(e) =>
            set(
              "value",
              valueFor(
                e.target.value as ResultDraft["value"]["kind"],
                value.value.raw,
              ),
            )
          }
        >
          {resultKinds.map((kind) => (
            <option value={kind} key={kind}>
              {kindLabels[kind]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Значение{suffix}
        <input
          value={value.value.raw}
          maxLength={512}
          required
          onChange={(e) =>
            set("value", valueFor(value.value.kind, e.target.value))
          }
        />
      </label>
      <label>
        Единица
        <input
          value={value.unit ?? ""}
          maxLength={512}
          onChange={(e) => set("unit", e.target.value || null)}
        />
      </label>
      <label>
        Референс как в бланке
        <input
          value={value.reference.raw ?? ""}
          maxLength={512}
          onChange={(e) =>
            set("reference", {
              ...value.reference,
              raw: e.target.value || null,
            })
          }
        />
      </label>
      <div className="field-pair">
        <label>
          Нижняя граница
          <input
            type="number"
            step="any"
            value={value.reference.low ?? ""}
            onChange={(e) => reference("low", e.target.value)}
          />
        </label>
        <label>
          Верхняя граница
          <input
            type="number"
            step="any"
            value={value.reference.high ?? ""}
            onChange={(e) => reference("high", e.target.value)}
          />
        </label>
      </div>
      <label>
        Метод
        <input
          value={value.method ?? ""}
          maxLength={512}
          onChange={(e) => set("method", e.target.value || null)}
        />
      </label>
      <label>
        Биоматериал
        <input
          value={value.specimen ?? ""}
          maxLength={512}
          onChange={(e) => set("specimen", e.target.value || null)}
        />
      </label>
      <label className="full">
        Заметка
        <textarea
          rows={2}
          maxLength={4000}
          value={value.notes ?? ""}
          onChange={(e) => set("notes", e.target.value || null)}
        />
      </label>
    </div>
  );
}

export function ImportPage({
  snapshot,
  manual = false,
}: {
  snapshot: Snapshot;
  manual?: boolean;
}) {
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [laboratory, setLaboratory] = useState("");
  const [title, setTitle] = useState("");
  const [manualRows, setManualRows] = useState<ResultDraft[]>([blankResult]);
  const [review, setReview] = useState<{
    payload: Payload;
    rows: ReviewRow[];
    sourceText: string;
    revision: string;
    originalDate: string | null;
  } | null>(null);
  const [draftDate, setDraftDate] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<number | null>(null);
  const data = snapshot.data;
  const checks = useMemo(
    () => (review ? reviewRows(data, review.payload, review.rows) : []),
    [data, review],
  );
  const timeline =
    review &&
    resolveTimelineDate(
      review.payload.study.collectionDate,
      review.payload.source,
    );

  function prepare(event?: FormEvent) {
    event?.preventDefault();
    setMessage("");
    setError("");
    try {
      const sourceText = manual
        ? JSON.stringify({
            schemaVersion: "1.0",
            source: {
              documentType: "lab_report",
              laboratory: laboratory || null,
              reportDate: null,
              language: "ru",
            },
            study: {
              collectionDate: date || null,
              title: title || null,
              specimen: null,
            },
            results: manualRows,
            warnings: [],
          })
        : text;
      const payload = parseImport(sourceText);
      setDraftDate(payload.study.collectionDate ?? "");
      setReview({
        payload,
        sourceText,
        rows: initialReview(payload, data),
        revision: snapshot.revision,
        originalDate: payload.study.collectionDate,
      });
      setEditor(null);
    } catch (issue) {
      setReview(null);
      setError(readableError(issue, "Не удалось подготовить импорт."));
    }
  }

  function updateRow(index: number, patch: Partial<ReviewRow>) {
    setReview(
      (current) =>
        current && {
          ...current,
          rows: current.rows.map((row, i) =>
            i === index ? { ...row, ...patch } : row,
          ),
        },
    );
  }

  function changeCollectionDate(value: string) {
    setDraftDate(value);
    setReview(
      (current) =>
        current && {
          ...current,
          payload: {
            ...current.payload,
            study: { ...current.payload.study, collectionDate: value || null },
          },
          rows: current.rows.map((row) => ({
            ...row,
            duplicateAction: "",
            duplicateId: "",
            checked: false,
          })),
        },
    );
  }

  function changeFallbackDate(
    key: "receivedDate" | "registeredDate",
    value: string,
  ) {
    setReview(
      (current) =>
        current && {
          ...current,
          payload: {
            ...current.payload,
            source: { ...current.payload.source, [key]: value || null },
          },
          rows: current.rows.map((row) => ({
            ...row,
            duplicateAction: "",
            duplicateId: "",
            checked: false,
          })),
        },
    );
  }

  async function save() {
    if (!review || busy || !checks.every((check) => check.ready)) return;
    setError("");
    setBusy(true);
    const count = review.rows.filter(
      (row) => row.duplicateAction !== "skip",
    ).length;
    const skipped = review.rows.length - count;
    try {
      const sourceHash = await sha256(review.sourceText);
      await db.change(
        (current) =>
          applyImport(
            current,
            review.payload,
            review.rows,
            sourceHash,
            manual ? "manual" : "paste",
            review.originalDate,
          ),
        review.revision,
      );
      setReview(null);
      setEditor(null);
      setText("");
      setManualRows([blankResult]);
      setDate("");
      setTitle("");
      setLaboratory("");
      setMessage(
        count
          ? `Сохранено результатов: ${count}.${skipped ? ` Пропущено: ${skipped}.` : ""}`
          : `Пропущено результатов: ${skipped}. База не изменилась.`,
      );
    } catch (issue) {
      setError(readableError(issue, "Сохранить не удалось. Пакет не записан."));
    } finally {
      setBusy(false);
    }
  }

  const summary = review?.rows.reduce(
    (counts, row, index) => {
      if (row.duplicateAction === "skip") counts.skip++;
      else if (row.duplicateAction === "replace") counts.replace++;
      else if (row.match === "unmatched") counts.unmatched++;
      else if (checks[index]?.ready) counts.add++;
      return counts;
    },
    { add: 0, skip: 0, replace: 0, unmatched: 0 },
  );

  return (
    <>
      <PageHeader
        title={manual ? "Ручной ввод" : "Импорт анализов"}
        description={
          manual
            ? "Внесите результаты исследования и проверьте их перед записью."
            : "Вставьте JSON из ChatGPT, сверьте строки с оригиналом и сохраните."
        }
      />
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!review &&
        (manual ? (
          <Panel title="Данные исследования" className="form-panel">
            <form onSubmit={prepare} className="stack">
              <div className="field-grid">
                <label>
                  Дата взятия
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <label>
                  Лаборатория
                  <input
                    value={laboratory}
                    maxLength={512}
                    onChange={(e) => setLaboratory(e.target.value)}
                  />
                </label>
                <label className="full">
                  Название исследования
                  <input
                    value={title}
                    maxLength={512}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
              </div>
              {manualRows.map((row, index) => (
                <fieldset key={row.sourceRow}>
                  <legend>Результат {index + 1}</legend>
                  <ResultFields
                    numbered
                    value={row}
                    onChange={(next) =>
                      setManualRows((old) =>
                        old.map((item, i) => (i === index ? next : item)),
                      )
                    }
                  />
                  {manualRows.length > 1 && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setManualRows((old) =>
                          old.filter((_, i) => i !== index),
                        )
                      }
                    >
                      Убрать результат
                    </Button>
                  )}
                </fieldset>
              ))}
              <div className="actions">
                <Button
                  onClick={() =>
                    setManualRows((old) => [
                      ...old,
                      {
                        ...blankResult,
                        sourceRow:
                          Math.max(...old.map((row) => row.sourceRow)) + 1,
                      },
                    ])
                  }
                >
                  <Plus size={16} /> Добавить строку
                </Button>
                <Button type="submit" variant="primary">
                  <ScanLine size={16} /> К проверке
                </Button>
              </div>
            </form>
          </Panel>
        ) : (
          <>
            <Notice>
              Lab Monitor обрабатывает вставленный JSON в этом браузере. Если вы
              загружаете бланк в ChatGPT, это отдельное действие в вашем
              аккаунте.
            </Notice>
            <Panel
              title="JSON исследования"
              description="Схема 1.0 · до 2 МБ"
              action={
                <Button
                  onClick={() => setText(JSON.stringify(sample(), null, 2))}
                >
                  <FileJson2 size={16} /> Вставить синтетический пример
                </Button>
              }
            >
              <form className="stack" onSubmit={prepare}>
                <label>
                  Данные JSON
                  <textarea
                    className="json-input"
                    spellCheck={false}
                    rows={13}
                    placeholder={'{\n  "schemaVersion": "1.0",\n  …\n}'}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    required
                  />
                </label>
                <div className="actions">
                  <Button type="submit" variant="primary">
                    <ScanLine size={16} /> Проверить JSON
                  </Button>
                </div>
              </form>
              {extractionPrompt && (
                <details className="filter-details">
                  <summary>Промпт для ChatGPT</summary>
                  <label>
                    Скопируйте текст и используйте в отдельном чате
                    <textarea
                      rows={8}
                      spellCheck={false}
                      readOnly
                      value={extractionPrompt}
                    />
                  </label>
                </details>
              )}
            </Panel>
          </>
        ))}
      {review && (
        <>
          <Panel
            title="Сверка с оригиналом"
            description={`${review.payload.study.title || "Исследование"} · ${review.payload.source.laboratory || "Лаборатория не указана"}`}
            action={
              <Button
                disabled={busy}
                onClick={() => {
                  setReview(null);
                  setError("");
                }}
              >
                Вернуться к вводу
              </Button>
            }
          >
            <div className="review-meta">
              <label>
                Дата взятия
                <input
                  type="date"
                  value={draftDate}
                  onChange={(e) => changeCollectionDate(e.target.value)}
                  disabled={busy}
                />
              </label>
              <span className="muted">
                Дата взятия в бланке: {showDate(review.originalDate)}
              </span>
              <Badge>Строк: {review.rows.length}</Badge>
            </div>
            {timeline?.date && timeline.basis !== "collection" && (
              <Notice>
                Для графика: {showDate(timeline.date)} ·{" "}
                {dateBasisLabels[timeline.basis].toLocaleLowerCase("ru")}
              </Notice>
            )}
            {!review.payload.study.collectionDate && (
              <details className="filter-details">
                <summary>Уточнить даты поступления и регистрации</summary>
                <div className="filters">
                  <label>
                    Дата поступления
                    <input
                      type="date"
                      value={review.payload.source.receivedDate ?? ""}
                      onChange={(e) =>
                        changeFallbackDate("receivedDate", e.target.value)
                      }
                      disabled={busy}
                    />
                  </label>
                  <label>
                    Дата регистрации
                    <input
                      type="date"
                      value={review.payload.source.registeredDate ?? ""}
                      onChange={(e) =>
                        changeFallbackDate("registeredDate", e.target.value)
                      }
                      disabled={busy}
                    />
                  </label>
                </div>
              </details>
            )}
            {review.payload.warnings.length > 0 && (
              <Notice tone="warning">
                <strong>Пометки из ChatGPT</strong>
                <ul>
                  {review.payload.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </Notice>
            )}
            <div className="table-scroll">
              <table className="review-table">
                <thead>
                  <tr>
                    <th scope="col">Строка и источник</th>
                    <th scope="col">Сопоставление</th>
                    <th scope="col">Проверка</th>
                  </tr>
                </thead>
                <tbody>
                  {review.rows.map((row, index) => {
                    const check = checks[index];
                    const original = review.payload.results[index];
                    return (
                      <ReviewRecord
                        key={original.sourceRow}
                        row={row}
                        original={original}
                        review={review.payload}
                        check={check}
                        data={data}
                        busy={busy}
                        editing={editor === index}
                        toggle={() =>
                          setEditor(editor === index ? null : index)
                        }
                        update={(patch) => updateRow(index, patch)}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="review-footer">
              <span className="muted">
                Добавить: {summary?.add} · Заменить: {summary?.replace} · Без
                сопоставления: {summary?.unmatched} · Пропустить:{" "}
                {summary?.skip}
              </span>
              <Button
                variant="primary"
                disabled={busy || !checks.every((check) => check.ready)}
                onClick={save}
              >
                <ClipboardCheck size={16} />{" "}
                {busy ? "Сохранение…" : "Подтвердить импорт"}
              </Button>
            </div>
          </Panel>
        </>
      )}
    </>
  );
}

function ReviewRecord({
  row,
  original,
  review,
  check,
  data,
  busy,
  editing,
  toggle,
  update,
}: {
  row: ReviewRow;
  original: ResultDraft;
  review: Payload;
  check: ReturnType<typeof reviewRows>[number];
  data: Snapshot["data"];
  busy: boolean;
  editing: boolean;
  toggle: () => void;
  update: (patch: Partial<ReviewRow>) => void;
}) {
  const corrected = JSON.stringify(row.result) !== JSON.stringify(original);
  return (
    <>
      <tr>
        <td>
          <strong>
            {original.sourceRow}. {original.name}
          </strong>
          <div className="number">
            {original.value.raw} {original.unit}
          </div>
          <div className="muted">
            Референс: {original.reference.raw ?? "не указан"}
          </div>
          {corrected && (
            <div className="correction">
              После сверки: {row.result.name} · {row.result.value.raw}{" "}
              {row.result.unit}
            </div>
          )}
          {row.result.value.number !== null && numberFromSource(row.result) && (
            <div className="muted">
              Число для расчётов: {row.result.value.operator}{" "}
              {numberFromSource(row.result)?.toString().replace(".", ",")}
            </div>
          )}
          {(original.method || original.specimen) && (
            <div className="muted">
              {[original.method, original.specimen].filter(Boolean).join(" · ")}
            </div>
          )}
          <Button
            variant="ghost"
            onClick={toggle}
            disabled={busy}
            aria-expanded={editing}
          >
            <Pencil size={14} /> {editing ? "Закрыть правку" : "Исправить"}
          </Button>
        </td>
        <td>
          <label className="sr-only" htmlFor={`match-${original.sourceRow}`}>
            Сопоставление строки {original.sourceRow}
          </label>
          <select
            id={`match-${original.sourceRow}`}
            disabled={busy}
            value={row.match}
            onChange={(e) =>
              update({
                match: e.target.value,
                checked: false,
                duplicateAction: "",
                duplicateId: "",
              })
            }
          >
            <option value="">Выберите показатель</option>
            <option value="new">Создать показатель</option>
            <option value="unmatched">Оставить без сопоставления</option>
            {data.biomarkers.map((marker) => (
              <option value={marker.id} key={marker.id}>
                {marker.canonicalNameRu}
                {marker.canonicalUnit ? ` · ${marker.canonicalUnit}` : ""}
                {!markerCompatible(marker, row.result, review.study.specimen)
                  ? " · отдельная серия"
                  : ""}
              </option>
            ))}
          </select>
          {check.duplicate && (
            <div className="duplicate-controls">
              <label>
                Действие с дублем
                <select
                  disabled={busy}
                  value={row.duplicateAction}
                  onChange={(e) =>
                    update({
                      duplicateAction: e.target
                        .value as ReviewRow["duplicateAction"],
                      duplicateId:
                        check.duplicates.length === 1
                          ? check.duplicates[0].id
                          : "",
                      checked: false,
                    })
                  }
                >
                  <option value="">Выберите действие</option>
                  <option value="skip">Пропустить</option>
                  <option value="separate">Сохранить отдельно</option>
                  {check.duplicates.length > 0 && (
                    <option value="replace">Заменить с историей</option>
                  )}
                </select>
              </label>
              {row.duplicateAction === "replace" && (
                <label>
                  Запись для замены
                  <select
                    value={row.duplicateId}
                    onChange={(e) =>
                      update({ duplicateId: e.target.value, checked: false })
                    }
                    disabled={busy}
                  >
                    <option value="">Выберите запись</option>
                    {check.duplicates.map((item, index) => (
                      <option value={item.id} key={item.id}>
                        {index + 1}. {showDate(item.collectedOn)} ·{" "}
                        {item.result.value.raw}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </td>
        <td>
          <Badge
            tone={
              check.errors.length ? "error" : check.ready ? "good" : "attention"
            }
          >
            {check.errors.length
              ? "Исправьте строку"
              : check.ready
                ? "К сохранению"
                : "Требуется сверка"}
          </Badge>
          {(check.errors.length || check.warnings.length) > 0 && (
            <ul className="row-notes">
              {[...check.errors, ...check.warnings].map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
          {row.duplicateAction !== "skip" && (
            <label className="check">
              <input
                type="checkbox"
                disabled={busy}
                checked={row.checked}
                onChange={(e) => update({ checked: e.target.checked })}
              />{" "}
              Строка {original.sourceRow} сверена
            </label>
          )}
        </td>
      </tr>
      {editing && (
        <tr>
          <td colSpan={3}>
            <fieldset disabled={busy}>
              <legend>Исправление строки {original.sourceRow}</legend>
              <ResultFields
                numbered
                value={row.result}
                onChange={(result) =>
                  update({
                    result,
                    checked: false,
                    duplicateAction: "",
                    duplicateId: "",
                  })
                }
              />
            </fieldset>
          </td>
        </tr>
      )}
    </>
  );
}

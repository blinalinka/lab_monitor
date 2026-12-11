import { useState, type FormEvent } from "react";
import { Archive, CircleCheck, Monitor, Moon, Plus, Sun } from "lucide-react";
import { sample } from "../application/examples";
import { timeline } from "../domain/analytics";
import { type DataSet, type PreferencesRecord } from "../domain/data";
import { normalizeName } from "../domain/import";
import { db } from "../infrastructure/database";
import {
  Badge,
  Button,
  Empty,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  readableError,
} from "./components";
import { Chart, NoChart } from "./Chart";

const themes = [
  { id: "light", label: "Светлая", Icon: Sun },
  { id: "dark", label: "Тёмная", Icon: Moon },
  { id: "system", label: "Как в системе", Icon: Monitor },
] as const;

export async function saveTheme(theme: PreferencesRecord["theme"]) {
  await db.change((data) => ({
    ...data,
    preferences: { ...data.preferences, theme },
  }));
}

export function Settings({ data }: { data: DataSet }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [markerId, setMarkerId] = useState("");
  const marker = data.biomarkers.find((item) => item.id === markerId);
  async function change(action: () => Promise<void>) {
    setError("");
    try {
      await action();
    } catch (issue) {
      setError(readableError(issue, "Изменение не сохранено."));
    }
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    await change(async () => {
      await db.change((current) => {
        const label = name.trim();
        if (
          !label ||
          current.categories.some(
            (item) => normalizeName(item.name) === normalizeName(label),
          )
        )
          throw new Error("Введите уникальное название категории.");
        const time = new Date().toISOString();
        return {
          ...current,
          categories: [
            ...current.categories,
            {
              id: crypto.randomUUID(),
              name: label,
              createdAt: time,
              updatedAt: time,
            },
          ],
        };
      });
      setName("");
    });
  }

  return (
    <>
      <PageHeader
        title="Настройки"
        description="Внешний вид, справочник и локальное хранилище."
      />
      {error && <Notice tone="error">{error}</Notice>}
      <Panel title="Тема оформления">
        <div className="theme-options">
          {themes.map(({ id, label, Icon }) => (
            <Button
              key={id}
              aria-pressed={data.preferences.theme === id}
              onClick={() => change(() => saveTheme(id))}
            >
              <Icon size={16} />
              {label}
            </Button>
          ))}
        </div>
      </Panel>
      <Panel
        title="Категории"
        description="Группируйте показатели для поиска и фильтрации."
      >
        {data.categories.length > 0 && (
          <div className="actions">
            {data.categories.map((item) => (
              <Badge key={item.id}>{item.name}</Badge>
            ))}
          </div>
        )}
        <form className="filters" onSubmit={add}>
          <label>
            Новая категория
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={512}
            />
          </label>
          <Button type="submit">
            <Plus size={16} /> Добавить категорию
          </Button>
        </form>
      </Panel>
      <Panel title="Справочник">
        <label className="short-field">
          Показатель
          <select
            value={markerId}
            onChange={(e) => setMarkerId(e.target.value)}
          >
            <option value="">Выберите показатель</option>
            {data.biomarkers.map((row) => (
              <option value={row.id} key={row.id}>
                {row.canonicalNameRu}
              </option>
            ))}
          </select>
        </label>
        {marker && (
          <form
            className="stack"
            key={marker.id}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void change(() =>
                db.change((current) => ({
                  ...current,
                  biomarkers: current.biomarkers.map((row) =>
                    row.id !== marker.id
                      ? row
                      : {
                          ...row,
                          canonicalNameRu:
                            String(fields.get("name")).trim() ||
                            row.canonicalNameRu,
                          synonyms: String(fields.get("synonyms"))
                            .split("\n")
                            .map((item) => item.trim())
                            .filter(Boolean),
                          categoryIds: fields.getAll("category").map(String),
                          updatedAt: new Date().toISOString(),
                        },
                  ),
                })),
              );
            }}
          >
            <div className="field-grid">
              <label>
                Название
                <input
                  name="name"
                  defaultValue={marker.canonicalNameRu}
                  required
                  maxLength={512}
                />
              </label>
              <label>
                Синонимы, по одному на строку
                <textarea
                  name="synonyms"
                  rows={3}
                  defaultValue={marker.synonyms.join("\n")}
                />
              </label>
            </div>
            {data.categories.length > 0 && (
              <fieldset className="inline-options">
                <legend>Категории показателя</legend>
                {data.categories.map((row) => (
                  <label key={row.id} className="check">
                    <input
                      type="checkbox"
                      name="category"
                      value={row.id}
                      defaultChecked={marker.categoryIds.includes(row.id)}
                    />
                    {row.name}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="actions">
              <Button type="submit" variant="primary">
                Сохранить настройки показателя
              </Button>
            </div>
          </form>
        )}
      </Panel>
      <Panel
        title="Хранилище"
        description="Данные привязаны к адресу сайта и профилю браузера. IndexedDB не шифруется приложением."
      >
        <LinkButton to="/backup">
          <Archive size={16} /> Резервные копии
        </LinkButton>
      </Panel>
    </>
  );
}

export function UIKit({ demo }: { demo: DataSet | null }) {
  const marker = demo?.biomarkers[0];
  const series = demo && marker ? timeline(demo, marker.id).series[0] : null;
  const row = sample().results[0];
  return (
    <>
      <PageHeader
        title="UI Kit"
        description="Компоненты, состояния и оформление на синтетических примерах."
      />
      <div className="two-up">
        <Panel title="Токены и типографика">
          <div className="swatches">
            {["canvas", "surface", "subtle", "accent", "focus"].map((tone) => (
              <div key={tone}>
                <span className={`swatch swatch-${tone}`} />
                <code>{tone}</code>
              </div>
            ))}
          </div>
          <div className="type-sample">Заголовок страницы</div>
          <p>Основной текст и подписи к элементам формы.</p>
          <div className="marker-number">
            12,3 <span>{row.unit}</span>
          </div>
        </Panel>
        <Panel title="Контролы">
          <div className="actions">
            <Button variant="primary">Основное действие</Button>
            <Button>Обычное</Button>
            <Button disabled>Недоступно</Button>
            <Button variant="danger">Удалить</Button>
          </div>
          <div className="field-grid">
            <label>
              Текстовое поле
              <input placeholder="Показатель А" />
            </label>
            <label>
              Выбор
              <select>
                <option>Показатель А</option>
                <option>Показатель Б</option>
              </select>
            </label>
          </div>
          <label className="check">
            <input type="checkbox" defaultChecked /> Строка сверена
          </label>
        </Panel>
      </div>
      <Panel title="Статусы">
        <div className="actions">
          <Badge tone="good">В пределах референса</Badge>
          <Badge tone="attention">↑ Выше референса</Badge>
          <Badge tone="attention">↓ Ниже референса</Badge>
          <Badge>Без оценки</Badge>
          <Badge tone="good">В пределах цели</Badge>
          <Badge tone="attention">Вне цели</Badge>
          <Badge tone="error">Системная ошибка</Badge>
        </div>
        <Notice tone="info">Системное сообщение</Notice>
        <Notice tone="success">Изменения сохранены</Notice>
        <Notice tone="warning">Требуется сверка</Notice>
        <Notice tone="error">Формат файла не поддерживается</Notice>
      </Panel>
      <Panel title="График и таблица">
        {series ? (
          <Chart title="Показатель А" series={series} compact />
        ) : (
          <NoChart />
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Пример</th>
                <th scope="col">Результат</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Показатель А</th>
                <td className="number">
                  {row.value.raw} {row.unit}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Пустое состояние">
        <Empty
          icon={<CircleCheck size={22} />}
          title="Всё проверено"
          description="Здесь появятся строки, требующие сверки."
        />
      </Panel>
    </>
  );
}

import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { sample } from "../../src/application/examples";

test("import review, dated chart, no external traffic, backup and restore", async ({
  page,
}, testInfo) => {
  const unexpected: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === "http://127.0.0.1:4178")
      return route.continue();
    unexpected.push(route.request().url());
    return route.abort();
  });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Обзор" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Добавьте первое исследование" }),
  ).toBeVisible();
  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content");
  expect(csp).toContain("connect-src 'none'");

  await page.getByRole("link", { name: "Импорт", exact: true }).click();
  const source = page.getByLabel("Данные JSON");
  await source.fill("{сбой");
  await page.getByRole("button", { name: "Проверить JSON" }).click();
  await expect(page.getByRole("alert")).toHaveText(/Некорректный JSON/);
  await page
    .getByRole("button", { name: "Вставить синтетический пример" })
    .click();
  await page.getByRole("button", { name: "Проверить JSON" }).click();
  const save = page.getByRole("button", { name: "Подтвердить импорт" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Сопоставление строки 1").selectOption("new");
  await page.getByLabel("Сопоставление строки 2").selectOption("new");
  await page.getByLabel("Строка 1 сверена").check();
  await expect(save).toBeDisabled();
  await page.getByLabel("Строка 2 сверена").check();
  await save.click();
  await expect(page.getByText("Сохранено результатов: 2.")).toBeVisible();

  await page
    .getByRole("navigation", { name: "Разделы" })
    .getByRole("link", { name: "Показатели" })
    .click();
  await page.getByLabel("Поиск показателей").fill("Показатель А");
  await page.getByRole("link", { name: "Показатель А", exact: true }).click();
  await expect(
    page.getByRole("img", { name: /Показатель А: 1 точек/ }),
  ).toBeVisible();
  await expect(page.getByTestId("trend-line")).toHaveCount(0);

  for (const index of [1, 5]) {
    await page.getByRole("link", { name: "Импорт", exact: true }).click();
    await page.getByLabel("Данные JSON").fill(JSON.stringify(sample(index)));
    await page.getByRole("button", { name: "Проверить JSON" }).click();
    await page.getByLabel("Строка 1 сверена").check();
    await page.getByLabel("Строка 2 сверена").check();
    await save.click();
    await expect(page.getByText("Сохранено результатов: 2.")).toBeVisible();
  }

  await page.getByRole("link", { name: "Импорт", exact: true }).click();
  await page
    .getByRole("button", { name: "Вставить синтетический пример" })
    .click();
  await page.getByRole("button", { name: "Проверить JSON" }).click();
  await expect(save).toBeDisabled();
  await expect(
    page.getByText("Найден возможный дубль в локальной базе."),
  ).toHaveCount(2);
  for (const select of await page.getByLabel("Действие с дублем").all())
    await select.selectOption("skip");
  await save.click();
  await expect(page.getByText(/Пропущено результатов: 2/)).toBeVisible();

  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Показатели" })
    .click();
  await page.getByRole("link", { name: "Показатель А", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("img", { name: /Показатель А: 3 точек/ }),
  ).toBeVisible();
  const pointList = await page.getByTestId("trend-line").getAttribute("points");
  const x = pointList!.split(" ").map((point) => Number(point.split(",")[0]));
  expect((x[1] - x[0]) / (x[2] - x[0])).toBeCloseTo(18 / 151, 6);
  await page
    .getByRole("button", { name: "Открыть", exact: true })
    .first()
    .click();
  await page.getByLabel("Значение", { exact: true }).fill("17,6");
  await page.getByRole("button", { name: "Сохранить исправление" }).click();
  await expect(
    page.getByText("Результат сохранён. Источник остался в истории."),
  ).toBeVisible();
  await expect(
    page.getByRole("table").getByText("17,6", { exact: true }),
  ).toBeVisible();

  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Резервные копии" })
    .click();
  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Скачать резервную копию" }).click(),
  ]);
  const backupPath = testInfo.outputPath("synthetic-backup.json");
  await backup.saveAs(backupPath);
  await page.getByLabel("Файл резервной копии").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from("{сбой"),
  });
  await expect(page.getByRole("alert")).toHaveText(
    /не содержит корректный JSON/,
  );
  await expect(
    page.getByRole("heading", { name: "Предпросмотр восстановления" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Очистить данные" }).click();
  await page.getByLabel(/Введите УДАЛИТЬ/).fill("УДАЛИТЬ");
  await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Скачать копию и очистить" }).click(),
  ]);
  await expect(page.getByText(/Локальные данные очищены/)).toBeVisible();
  await page.getByLabel("Файл резервной копии").setInputFiles(backupPath);
  await expect(
    page.getByRole("heading", { name: "Предпросмотр восстановления" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Восстановить копию" }),
  ).toBeDisabled();
  await page.getByLabel("Подтверждаю замену локальной базы").check();
  await page.getByRole("button", { name: "Восстановить копию" }).click();
  await expect(
    page.getByText("Копия восстановлена. Измерений: 6."),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Показатели" })
    .click();
  await page.getByRole("link", { name: "Показатель А", exact: true }).click();
  await expect(
    page.getByRole("img", { name: /Показатель А: 3 точек/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("table").getByText("17,6", { exact: true }),
  ).toBeVisible();
  expect(pageErrors).toEqual([]);
  expect(unexpected).toEqual([]);
});

test("UI Kit, keyboard skip, both quality themes and desktop screenshots", async ({
  page,
}, testInfo) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Обзор" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Перейти к содержимому" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("button", { name: "Загрузить демо-данные" }).click();
  await expect(
    page.getByRole("heading", { name: "Избранные показатели" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("overview-light.png"),
    fullPage: true,
  });
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "UI Kit" })
    .click();
  await expect(
    page.getByRole("img", { name: /Показатель А: 6 точек/ }),
  ).toBeVisible();
  const light = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(light.violations).toEqual([]);
  await page.getByRole("button", { name: "Включить тёмную тему" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const dark = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(dark.violations).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("ui-kit-dark.png"),
    fullPage: true,
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("manual qualitative entry and saved view work at tablet width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto("./#/manual");
  await expect(
    page.getByRole("heading", { name: "Ручной ввод" }),
  ).toBeVisible();
  await page
    .getByLabel("Название, строка 1", { exact: true })
    .fill("Показатель В");
  await page
    .getByRole("combobox", { name: "Тип результата", exact: true })
    .selectOption("qualitative");
  await page
    .getByLabel("Значение, строка 1", { exact: true })
    .fill("Учебное состояние");
  await page.getByRole("button", { name: "К проверке" }).click();
  await page.getByLabel("Сопоставление строки 1").selectOption("new");
  await expect(page.getByText(/Дата взятия не указана/)).toBeVisible();
  await page.getByLabel("Строка 1 сверена").check();
  await page.getByRole("button", { name: "Подтвердить импорт" }).click();
  await expect(page.getByText("Сохранено результатов: 1.")).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Показатели" })
    .click();
  await page.getByRole("link", { name: "Показатель В", exact: true }).click();
  await expect(
    page.getByRole("table").getByText("Учебное состояние", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("trend-line")).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Динамика" })
    .click();
  await page.getByRole("checkbox", { name: "Показатель В" }).check();
  await page.getByLabel("Название представления").fill("Учебная хронология");
  await page.getByRole("button", { name: "Сохранить представление" }).click();
  await expect(page.getByText("Представление сохранено.")).toBeVisible();
  await page.reload();
  await page
    .getByRole("combobox", { name: "Сохранённые представления" })
    .selectOption({ label: "Учебная хронология" });
  await expect(
    page.getByRole("checkbox", { name: "Показатель В" }),
  ).toBeChecked();
  expect(
    await page.locator("body").evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(900);
});

test("import uses intake date, and an existing undated study can be completed in place", async ({
  page,
}) => {
  const withDates = sample();
  withDates.study.title = "Учебный бланк с датой поступления";
  withDates.study.collectionDate = null;
  withDates.source.receivedDate = "2030-01-16";
  withDates.source.registeredDate = "2030-01-14";
  await page.goto("./#/import");
  await page.getByLabel("Данные JSON").fill(JSON.stringify(withDates));
  await page.getByRole("button", { name: "Проверить JSON" }).click();
  await expect(
    page.getByText("Для графика: 16.01.2030 · дата поступления"),
  ).toBeVisible();
  await page.getByLabel("Сопоставление строки 1").selectOption("new");
  await page.getByLabel("Сопоставление строки 2").selectOption("new");
  for (const index of [1, 2])
    await page.getByLabel(`Строка ${index} сверена`).check();
  await page.getByRole("button", { name: "Подтвердить импорт" }).click();
  await expect(page.getByText("Сохранено результатов: 2.")).toBeVisible();

  const withoutDates = sample(1);
  withoutDates.study.title = "Учебный бланк без даты";
  withoutDates.study.collectionDate = null;
  await page.getByLabel("Данные JSON").fill(JSON.stringify(withoutDates));
  await page.getByRole("button", { name: "Проверить JSON" }).click();
  await expect(
    page.getByText(/Результат не попадёт на ось времени/),
  ).toHaveCount(2);
  for (const index of [1, 2])
    await page.getByLabel(`Строка ${index} сверена`).check();
  await page.getByRole("button", { name: "Подтвердить импорт" }).click();
  await expect(page.getByText("Сохранено результатов: 2.")).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Исследования" })
    .click();
  await page.getByText("Учебный бланк без даты", { exact: true }).click();
  await page.getByRole("button", { name: "Добавить дату" }).click();
  await page.getByLabel("Дата регистрации", { exact: true }).fill("2030-02-01");
  await page.getByRole("button", { name: "Сохранить дату" }).click();
  await expect(page.getByText("Дата исследования сохранена.")).toBeVisible();
  await expect(page.getByText(/01\.02\.2030 · дата регистрации/)).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Показатели" })
    .click();
  await page.getByRole("link", { name: "Показатель А", exact: true }).click();
  await expect(
    page.getByRole("img", { name: /Показатель А: 2 точек/ }),
  ).toBeVisible();
  await expect(page.getByTestId("trend-line")).toBeVisible();
});

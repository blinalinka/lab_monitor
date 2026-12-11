# Дизайн система Lab Monitor

## Визуальное направление

Утвержденное направление сочетает лаконичность Linear, аналитическую структуру Grafana, нейтральные компоненты shadcn ui и аккуратную темную тему Raycast. Интерфейс спокойный, компактный и профессиональный: тонкие границы, минимум теней, цвет преимущественно передает смысл.

## Принципы

- Три уровня токенов: primitives, semantic, component.
- Никаких произвольных HEX, отступов и радиусов внутри продуктовых компонентов.
- Медицинские статусы, системные статусы и цвета графиков — независимые палитры.
- Цвет никогда не является единственным носителем информации.
- Настройки показателя отделены от настроек его визуализации.
- Все компоненты и состояния представлены на странице UI Kit.

## Типографика

Inter с кириллицей включается локально в сборку. Fallback: system-ui, sans-serif. Основной текст 14 px с line-height 20 px, вторичный 13/18, подписи 12/16. Заголовки страниц 24/32 semibold, секций 18/26 semibold, карточек 14/20 medium. Числа используют `font-variant-numeric: tabular-nums`.

## Сетка и размеры

- Базовая сетка 4 px; 2 px допустим только внутри компактных элементов.
- Отступы: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Страница desktop: боковая навигация 224 px, контент с полями 24 px, разумный max width только на формах; аналитические таблицы используют ширину окна.
- Дашборд: 12 колонок, gap 16 px.
- Контролы: S 28 px, M 32 px по умолчанию, L 40 px.
- Кликабельная область иконки не меньше 32 px на desktop и 44 px на touch устройствах.

## Радиусы и тени

- chip и tag: 4 px;
- button, input, select: 6 px;
- card, dropdown, popover: 8 px;
- modal: 12 px;
- индикатор: full.

Обычные карточки без тени. Тень допускается только для плавающих overlay и должна быть семантическим токеном.

## Цветовые токены

Рекомендуемые primitives могут корректироваться после проверки контраста, но semantic API фиксирован:

```css
:root {
  --bg-canvas: #f7f8fa;
  --bg-surface: #ffffff;
  --bg-subtle: #f1f3f5;
  --text-primary: #181a1f;
  --text-secondary: #5f6672;
  --text-muted: #858c98;
  --border-default: #dfe3e8;
  --border-strong: #c8cdd5;
  --accent-default: #4f6fae;
  --accent-hover: #425f98;
  --focus-ring: #6488d1;
}

[data-theme="dark"] {
  --bg-canvas: #111318;
  --bg-surface: #171a20;
  --bg-subtle: #1e222a;
  --text-primary: #f0f2f5;
  --text-secondary: #b6bdc8;
  --text-muted: #858e9d;
  --border-default: #2b3039;
  --border-strong: #3a414d;
  --accent-default: #82a2df;
  --accent-hover: #9ab5e8;
  --focus-ring: #9ab5e8;
}
```

После реализации каждый текстовый и интерактивный токен проверяется на WCAG AA. Если значение не проходит контраст, меняется primitive, но не имя semantic токена.

## Семантика статусов

### Медицинские

- `medical-within-range`: в пределах референса;
- `medical-above-range`: выше верхней границы;
- `medical-below-range`: ниже нижней границы;
- `medical-within-target`: в пределах личной цели;
- `medical-outside-target`: вне личной цели;
- `medical-unknown`: недостаточно данных.

Отклонение от лабораторного референса по умолчанию янтарное, с текстом и стрелкой. Красный зарезервирован для системной ошибки и деструктивного действия. Приложение не называет отклонение опасным.

### Системные

`info`, `success`, `warning`, `error`, `destructive`, `disabled`. Они не используются для клинической оценки.

## Графики

Палитра серий независима от accent и статусов. Минимум шесть различимых цветов в обеих темах. Дополнительно обязательны стили линий и маркеров: solid, dashed, dotted, circle, square, diamond.

Токены: `chart-grid`, `chart-axis`, `chart-tooltip`, `chart-reference`, `chart-target`, `chart-event`, `chart-selection`, `chart-series-1..8`. Ось X пропорциональна времени. Референс — полупрозрачная область, цель — другой паттерн или контур. При одной точке линия не рисуется.

## Компоненты

- Actions: Button, IconButton, ButtonGroup.
- Inputs: Input, Textarea, Select, MultiSelect, NumberInput, DateInput.
- Selection: Checkbox, Radio, Switch, SegmentedControl.
- Navigation: Sidebar, Tabs, Breadcrumbs, Pagination.
- Data display: Table, Tag, Chip, Status, Tooltip, DefinitionList.
- Containers: Card, Section, Accordion, Divider.
- Overlays: Modal, Drawer, Popover, Dropdown.
- Feedback: InlineAlert, Toast, Skeleton, EmptyState, ErrorState.
- Analytics: StatCard, Sparkline, TimeSeriesChart, RangeBar, Legend.
- Dashboard: Widget, WidgetHeader, Grid, EditToolbar.
- Import: JsonPasteArea, ValidationSummary, ReviewTable, MatchSelector, DuplicateResolver.

## Состояния

Каждый интерактивный компонент имеет default, hover, active, focus visible, disabled, loading и error, если применимо. Страницы имеют loading, empty, partial, error, offline и ready. Таблицы поддерживают клавиатурный фокус и не скрывают смысл в tooltip.

## Контент

- Короткие русские подписи в нейтральном тоне.
- Даты отображаются как `11 декабря 2026`, в таблицах допустимо `11.12.2026`; хранятся ISO.
- Десятичный разделитель в UI — запятая, в JSON — точка.
- Формулировки: `выше референса`, а не `плохо`; `требуется проверка`, а не `ошибка анализа`.
- Все demo значения явно синтетические и не похожи на персональные записи.

## Адаптивность

Основная ширина — от 1280 px. При 1024–1279 px боковая панель сворачивается, сетка упрощается. Ниже 1024 px приложение остается доступным для просмотра и простого ввода, но сложный редактор дашборда может показывать рекомендацию открыть desktop. Горизонтальные таблицы используют контролируемый scroll и закрепленную первую колонку.

## UI Kit как критерий готовности

Страница `/ui-kit` содержит токены, типографику, контролы, таблицы, медицинские и системные статусы, графики и все состояния в светлой и темной темах. Изменение общего компонента принимается только после проверки этой страницы, визуальных снимков и клавиатуры.


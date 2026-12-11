import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import { liveQuery } from "dexie";
import {
  Activity,
  Archive,
  Beaker,
  ChartNoAxesCombined,
  Component,
  FlaskConical,
  LayoutDashboard,
  Moon,
  Settings2,
  ShieldCheck,
  Sun,
  Upload,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./ui/style.css";
import { type DataSet } from "./domain/data";
import { db, type Snapshot } from "./infrastructure/database";
import { makeDemo } from "./application/examples";
import { Button, Empty, LinkButton, Notice } from "./ui/components";
import { Overview, Studies } from "./ui/Overview";
import { ImportPage } from "./ui/ImportPage";
import { Dynamics, MarkerDetail, Markers } from "./ui/Markers";
import { BackupPage } from "./ui/BackupPage";
import { Settings, UIKit, saveTheme } from "./ui/Settings";

const primary = [
  { to: "/", label: "Обзор", Icon: LayoutDashboard },
  { to: "/markers", label: "Показатели", Icon: Activity },
  { to: "/dynamics", label: "Динамика", Icon: ChartNoAxesCombined },
  { to: "/studies", label: "Исследования", Icon: FlaskConical },
];
const secondary = [
  { to: "/backup", label: "Резервные копии", Icon: Archive },
  { to: "/settings", label: "Настройки", Icon: Settings2 },
  { to: "/ui-kit", label: "UI Kit", Icon: Component },
];

function UIKitRoute() {
  const [demo, setDemo] = useState<DataSet | null>(null);
  useEffect(() => {
    let active = true;
    makeDemo()
      .then((data) => {
        if (active) setDemo(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return <UIKit demo={demo} />;
}

function MarkerRoute({ snapshot }: { snapshot: Snapshot }) {
  const { id } = useParams();
  const marker = snapshot.data.biomarkers.find((item) => item.id === id);
  return marker ? (
    <MarkerDetail key={marker.id} marker={marker} snapshot={snapshot} />
  ) : (
    <Empty
      title="Показатель не найден"
      description="Вернитесь в справочник, чтобы выбрать показатель."
      actions={<LinkButton to="/markers">Открыть справочник</LinkButton>}
    />
  );
}

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failure, setFailure] = useState("");
  const [themeFailure, setThemeFailure] = useState(false);
  const [systemDark, setSystemDark] = useState(
    () => matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const location = useLocation();
  const theme = snapshot?.data.preferences.theme ?? "system";
  const dark = theme === "dark" || (theme === "system" && systemDark);
  const label =
    [...primary, ...secondary].find(
      (item) =>
        item.to === location.pathname ||
        (item.to !== "/" && location.pathname.startsWith(`${item.to}/`)),
    )?.label ?? (location.pathname === "/manual" ? "Ручной ввод" : "Импорт");

  useEffect(() => {
    const observable = liveQuery(() => db.snapshot());
    const subscriber = observable.subscribe({
      next: setSnapshot,
      error: () =>
        setFailure(
          "Не удалось открыть локальное хранилище. Проверьте доступ браузера к данным сайта и обновите страницу.",
        ),
    });
    return () => subscriber.unsubscribe();
  }, []);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onTheme = (event: MediaQueryListEvent) =>
      setSystemDark(event.matches);
    media.addEventListener("change", onTheme);
    return () => media.removeEventListener("change", onTheme);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    document.title = `${label} · Lab Monitor`;
  }, [label]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#workspace"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("workspace")?.focus();
        }}
      >
        Перейти к содержимому
      </a>
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-icon">
            <Beaker size={21} strokeWidth={2} />
          </span>
          <span className="brand-name">
            Lab Monitor<small>Личный кабинет</small>
          </span>
        </Link>
        <nav className="sidebar-nav" aria-label="Разделы">
          <div className="nav-group">
            <span className="nav-label">Данные</span>
            {primary.map(({ to, label: title, Icon }) => (
              <NavLink key={to} to={to} end={to === "/"} title={title}>
                <Icon size={17} /> <span>{title}</span>
              </NavLink>
            ))}
          </div>
          <div className="nav-group">
            <span className="nav-label">Приложение</span>
            {secondary.map(({ to, label: title, Icon }) => (
              <NavLink key={to} to={to} title={title}>
                <Icon size={17} /> <span>{title}</span>
              </NavLink>
            ))}
          </div>
        </nav>
        <div className="sidebar-footer">
          <ShieldCheck size={17} aria-hidden="true" />
          <span>Локальное хранилище</span>
        </div>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Кабинет</span>
            <span aria-hidden="true">/</span>
            <strong>{label}</strong>
          </div>
          <div className="actions">
            <Button
              className="icon-button"
              variant="ghost"
              title={dark ? "Светлая тема" : "Тёмная тема"}
              aria-label={
                dark ? "Включить светлую тему" : "Включить тёмную тему"
              }
              disabled={!snapshot}
              onClick={() => {
                setThemeFailure(false);
                void saveTheme(dark ? "light" : "dark").catch(() =>
                  setThemeFailure(true),
                );
              }}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </Button>
            <LinkButton to="/import" primary>
              <Upload size={15} /> Импорт
            </LinkButton>
          </div>
        </header>
        <main id="workspace" className="workspace" tabIndex={-1}>
          {themeFailure && (
            <Notice tone="error">Не удалось сохранить тему.</Notice>
          )}
          {failure ? (
            <Notice tone="error">{failure}</Notice>
          ) : snapshot ? (
            <Routes>
              <Route path="/" element={<Overview snapshot={snapshot} />} />
              <Route
                path="/markers"
                element={<Markers snapshot={snapshot} />}
              />
              <Route
                path="/markers/:id"
                element={<MarkerRoute snapshot={snapshot} />}
              />
              <Route
                path="/dynamics"
                element={<Dynamics data={snapshot.data} />}
              />
              <Route
                path="/studies"
                element={<Studies snapshot={snapshot} />}
              />
              <Route
                path="/import"
                element={<ImportPage key="import" snapshot={snapshot} />}
              />
              <Route
                path="/manual"
                element={<ImportPage key="manual" snapshot={snapshot} manual />}
              />
              <Route
                path="/backup"
                element={<BackupPage snapshot={snapshot} />}
              />
              <Route
                path="/settings"
                element={<Settings data={snapshot.data} />}
              />
              <Route path="/ui-kit" element={<UIKitRoute />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          ) : (
            <div className="panel loading-state" role="status">
              Открываем локальное хранилище…
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </React.StrictMode>,
);

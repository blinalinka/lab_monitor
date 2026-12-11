import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  AlertCircle,
  Check,
  CircleHelp,
  Info,
  ShieldAlert,
} from "lucide-react";
import { Link } from "react-router-dom";
import { labStatus } from "../domain/analytics";
import type { MeasurementRecord } from "../domain/data";

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "secondary" | "primary" | "ghost" | "danger";
}) {
  return (
    <button
      type="button"
      className={`button button-${variant} ${className}`}
      {...props}
    />
  );
}

export function LinkButton({
  to,
  children,
  primary = false,
}: {
  to: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <Link
      to={to}
      className={`button button-${primary ? "primary" : "secondary"}`}
    >
      {children}
    </Link>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  className = "",
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <div className="panel-heading">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "warning" | "error" | "success";
  children: ReactNode;
}) {
  const Icon = {
    info: Info,
    warning: ShieldAlert,
    error: AlertCircle,
    success: Check,
  }[tone];
  return (
    <div
      className={`notice notice-${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <Icon size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function Empty({
  icon,
  title,
  description,
  actions,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon ?? <CircleHelp size={22} />}</div>
      <h3>{title}</h3>
      <p>{description}</p>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "brand" | "good" | "attention" | "error";
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function LabBadge({ row }: { row: MeasurementRecord }) {
  const status = labStatus(row);
  if (status === "above")
    return <Badge tone="attention">↑ Выше референса</Badge>;
  if (status === "below")
    return <Badge tone="attention">↓ Ниже референса</Badge>;
  if (status === "within")
    return <Badge tone="good">В пределах референса</Badge>;
  return <Badge>Без оценки</Badge>;
}

export const kindLabels = {
  numeric: "Числовой",
  qualitative: "Качественный",
  bounded: "С границей",
  text: "Текстовый",
};

export function readableError(error: unknown, fallback: string) {
  return error instanceof Error && error.constructor === Error && error.message
    ? error.message
    : fallback;
}

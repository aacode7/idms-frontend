"use client";

import type { ReactNode } from "react";
import { ApiError } from "../../lib/auth/api";
import { AppBar } from "../app-bar";

/** Shared frame for the account, user and team screens. */
export function PageFrame({
  back,
  eyebrow,
  title,
  lead,
  actions,
  wide,
  children,
}: {
  back: { href: string; label: string };
  eyebrow: string;
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  /** Uses the full window width, for screens with columns side by side. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="home admin-page">
      <AppBar />
      <div className={wide ? "admin-body admin-body-wide" : "admin-body"}>
        <a className="admin-back" href={back.href}>
          ← {back.label}
        </a>
        <div className="admin-head">
          <div>
            <p className="admin-eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            {lead && <p className="admin-lead">{lead}</p>}
          </div>
          {actions && <div className="admin-head-actions">{actions}</div>}
        </div>
        {children}
      </div>
    </main>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busyLabel,
  danger,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  danger?: boolean;
  busy: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="delete-backdrop" role="presentation">
      <section
        className="delete-dialog admin-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-busy={busy}
      >
        <h2 id="confirm-dialog-title">{title}</h2>
        {children}
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={onCancel}
            autoFocus
          >
            Cancel
          </button>
          <button
            className={danger ? "danger" : "admin-primary"}
            type="button"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

export function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "You don't have permission to do that.";
    if (error.status >= 500) return fallback;
    return error.message;
  }
  return fallback;
}

export const formatDateTime = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "Never";

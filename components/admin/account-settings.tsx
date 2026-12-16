"use client";

import { FormEvent, useState } from "react";
import { ApiError, changePassword } from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import { minPasswordLength, roleLabels } from "../../types/auth";
import { PasswordInput } from "../auth/password-input";
import { errorText, PageFrame } from "./page-frame";

export function AccountSettings() {
  const { mode, user } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setDone(false);
    if (next.length < minPasswordLength) {
      setError(`Use at least ${minPasswordLength} characters.`);
      return;
    }
    if (next !== confirm) {
      setError("The two new passwords don't match.");
      return;
    }
    setSaving(true);
    try {
      await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === "invalid_credentials"
          ? "Your current password is not correct."
          : errorText(failure, "Your password could not be changed."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Dashboard" }}
      eyebrow="ACCOUNT"
      title="Account and password"
    >
      {mode !== "enabled" || !user ? (
        <p className="admin-notice">
          Account settings become available when sign-in is switched on for this
          server.
        </p>
      ) : (
        <div className="account-grid">
          <section className="admin-card" aria-labelledby="profile-title">
            <h2 id="profile-title">Your details</h2>
            <dl className="account-details">
              <dt>Name</dt>
              <dd>{user.name}</dd>
              <dt>Email</dt>
              <dd>{user.email}</dd>
              <dt>Main role</dt>
              <dd>{roleLabels[user.role] ?? user.role}</dd>
            </dl>
            <p className="admin-muted">
              To change your name, email or role, ask your IDMS admin.
            </p>
          </section>
          <form
            className="admin-card admin-form"
            onSubmit={submit}
            aria-labelledby="password-title"
          >
            <h2 id="password-title">Change password</h2>
            {done && (
              <p className="admin-notice admin-notice-ok" role="status">
                Your password was changed. Other devices were signed out.
              </p>
            )}
            {error && (
              <p className="admin-notice admin-notice-error" role="alert">
                {error}
              </p>
            )}
            <label htmlFor="current-password">Current password</label>
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              value={current}
              onChange={setCurrent}
              required
            />
            <label htmlFor="account-new-password">New password</label>
            <PasswordInput
              id="account-new-password"
              autoComplete="new-password"
              value={next}
              onChange={setNext}
              describedBy="account-password-rule"
              required
            />
            <p id="account-password-rule" className="admin-field-hint">
              At least {minPasswordLength} characters.
            </p>
            <label htmlFor="account-confirm-password">
              Confirm new password
            </label>
            <PasswordInput
              id="account-confirm-password"
              autoComplete="new-password"
              value={confirm}
              onChange={setConfirm}
              required
            />
            <button className="admin-primary" disabled={saving}>
              {saving ? "Saving…" : "Change password"}
            </button>
          </form>
        </div>
      )}
    </PageFrame>
  );
}

"use client";

import { FormEvent, useMemo, useRef, useState } from "react";
import {
  ApiError,
  changePassword,
  deleteSignature,
  signatureUrl,
  updateMe,
  uploadSignature,
} from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import { currentZoneName, DATE_FORMATS, formatDateTime, timeZones } from "../../lib/dates";
import { minPasswordLength, type DateFormat } from "../../types/auth";
import { useRoles } from "../../lib/roles";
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
      title="Your profile and account"
    >
      {mode !== "enabled" || !user ? (
        <p className="admin-notice">
          Account settings become available when sign-in is switched on for this
          server.
        </p>
      ) : (
        <div className="account-grid">
          <ProfileForm />
          <Signature />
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
          <EmailNotifications />
        </div>
      )}
    </PageFrame>
  );
}

/** FRS 3.2: switch notification emails on or off. Saved as soon as it changes. */
function EmailNotifications() {
  const { user, updateUser } = useAuth();
  // The switch moves at once; it goes back if saving fails.
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  // Servers without notifications don't send the field: nothing to switch.
  if (!user || user.email_notifications === undefined) return null;
  const on = pending ?? user.email_notifications;

  async function change(next: boolean) {
    setPending(next);
    setError("");
    setSaved("");
    try {
      updateUser(await updateMe({ email_notifications: next }));
      setSaved(next ? "Notification emails are on." : "Notification emails are off.");
    } catch (failure) {
      setError(errorText(failure, "Your setting could not be saved."));
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="notifications-title">
      <h2 id="notifications-title">Email notifications</h2>
      <label className="account-switch">
        <input
          type="checkbox"
          checked={on}
          disabled={pending !== null}
          onChange={(event) => void change(event.target.checked)}
        />
        <span>Email me about my documents</span>
      </label>
      <p className="admin-muted">
        When a document is sent or returned to you, when a document you work on
        changes stage, when someone comments in a thread you wrote in, and when
        someone mentions you with @. Emails link to the document; they never
        include comment text.
      </p>
      {saved && (
        <p className="admin-notice admin-notice-ok" role="status">
          {saved}
        </p>
      )}
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

const SIGNATURE_MAX_BYTES = 1024 * 1024;

/** FRS 3.2 Profile: name, time zone and date format. Email and role are set by an Admin. */
function ProfileForm() {
  const { user, updateUser } = useAuth();
  const { label: roleLabel } = useRoles();
  const [name, setName] = useState(user?.name ?? "");
  const [zone, setZone] = useState(user?.time_zone ?? "");
  const [format, setFormat] = useState<DateFormat | "">(user?.date_format ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const zones = useMemo(() => timeZones(), []);
  const browserZone = useMemo(() => currentZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  if (!user) return null;
  // A zone the browser does not list (set elsewhere) still shows as chosen.
  const zoneOptions = zone && !zones.includes(zone) ? [zone, ...zones] : zones;
  const changed =
    name.trim() !== user.name || zone !== (user.time_zone ?? "") || format !== (user.date_format ?? "");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setError("");
    setSaved(false);
    if (!name.trim()) {
      setError("Enter your name.");
      return;
    }
    setSaving(true);
    try {
      const changes: Parameters<typeof updateMe>[0] = {};
      if (name.trim() !== user.name) changes.name = name.trim();
      if (zone !== (user.time_zone ?? "")) changes.time_zone = zone || null;
      if (format !== (user.date_format ?? "")) changes.date_format = format || null;
      const next = await updateMe(changes);
      updateUser(next);
      setName(next.name);
      setSaved(true);
    } catch (failure) {
      setError(errorText(failure, "Your profile could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-card admin-form" onSubmit={submit} aria-labelledby="profile-title">
      <h2 id="profile-title">Your profile</h2>
      {saved && (
        <p className="admin-notice admin-notice-ok" role="status">
          Your profile was saved.
        </p>
      )}
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      <label htmlFor="profile-name">Name</label>
      <input
        id="profile-name"
        value={name}
        maxLength={255}
        autoComplete="name"
        onChange={(event) => setName(event.target.value)}
        required
      />
      <dl className="account-details">
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Main role</dt>
        <dd>{roleLabel(user.role)}</dd>
        {user.company_name && (
          <>
            <dt>Company</dt>
            <dd>{user.company_name}</dd>
          </>
        )}
        {user.location_name && (
          <>
            <dt>Location</dt>
            <dd>{user.location_name}</dd>
          </>
        )}
      </dl>
      <p className="admin-field-hint">To change your email, role, company or location, ask your IDMS admin.</p>
      <label htmlFor="profile-time-zone">Time zone</label>
      <select id="profile-time-zone" value={zone} onChange={(event) => setZone(event.target.value)}>
        <option value="">This computer&apos;s time zone ({browserZone})</option>
        {zoneOptions.map((value) => (
          <option key={value} value={value}>
            {value.replace(/_/g, " ")}
          </option>
        ))}
      </select>
      <label htmlFor="profile-date-format">Date format</label>
      <select
        id="profile-date-format"
        value={format}
        onChange={(event) => setFormat(event.target.value as DateFormat | "")}
      >
        <option value="">Default (DD-MM-YYYY)</option>
        {DATE_FORMATS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.value} · {option.example}
          </option>
        ))}
      </select>
      <p className="admin-field-hint">
        Dates and times everywhere in IDMS use these settings. Right now:{" "}
        <strong>{formatDateTime(new Date())}</strong>
      </p>
      <button className="admin-primary" disabled={saving || !changed}>
        {saving ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}

/** FRS 3.2 Profile: a signature image (PNG or JPEG, up to 1 MB), for cover sheets later. */
function Signature() {
  const { user, updateUser } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  if (!user || user.signature_updated_at === undefined) return null; // older server
  const has = Boolean(user.signature_updated_at);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError("");
    setNotice("");
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setError("Choose a PNG or JPEG image.");
      return;
    }
    if (file.size > SIGNATURE_MAX_BYTES) {
      setError("The image must be 1 MB or smaller.");
      return;
    }
    setBusy(true);
    try {
      updateUser(await uploadSignature(file));
      setNotice("Your signature was saved.");
    } catch (failure) {
      setError(errorText(failure, "Your signature could not be saved."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      updateUser(await deleteSignature());
      setNotice("Your signature was removed.");
    } catch (failure) {
      setError(errorText(failure, "Your signature could not be removed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="signature-title">
      <h2 id="signature-title">Signature</h2>
      <div className="account-signature">
        {has ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signatureUrl(user.signature_updated_at ?? "")} alt="Your signature" />
        ) : (
          <span className="admin-muted">No signature yet</span>
        )}
      </div>
      <p className="admin-muted">
        A PNG or JPEG image of your signature, up to 1 MB. Only you can see it here; it will be
        used on document cover sheets.
      </p>
      {notice && (
        <p className="admin-notice admin-notice-ok" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      <div className="account-signature-actions">
        <label className={`button secondary ${busy ? "is-disabled" : ""}`}>
          {has ? "Replace image" : "Upload image"}
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg"
            aria-label="Signature image"
            disabled={busy}
            onChange={(event) => void upload(event.target.files?.[0])}
          />
        </label>
        {has && (
          <button type="button" className="secondary" disabled={busy} onClick={() => void remove()}>
            Remove
          </button>
        )}
      </div>
    </section>
  );
}

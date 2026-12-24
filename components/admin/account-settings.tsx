"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  getSignature,
  removeSignature,
  updateProfile,
  uploadSignature,
} from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import { errorText, PageFrame } from "./page-frame";

const dateFormats = ["", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "DD MMM YYYY"];

/** Time zones the browser knows, with the person's own first. */
function timeZones(current: string | null): string[] {
  const intl = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  const all = intl.supportedValuesOf?.("timeZone") ?? [];
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [...new Set([current ?? "", local, ...all].filter(Boolean))];
}

export function AccountSettings() {
  const { mode, user, refresh } = useAuth();
  const [name, setName] = useState("");
  const [timeZone, setTimeZone] = useState("");
  const [dateFormat, setDateFormat] = useState("");
  const [emails, setEmails] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [signature, setSignature] = useState<string | null>(null);
  const [signatureBusy, setSignatureBusy] = useState(false);
  const [signatureError, setSignatureError] = useState("");

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setTimeZone(user.time_zone ?? "");
    setDateFormat(user.date_format ?? "");
    setEmails(user.email_notifications);
  }, [user]);

  useEffect(() => {
    if (!user?.has_signature) {
      setSignature(null);
      return;
    }
    getSignature()
      .then((link) => setSignature(link.url))
      .catch(() => setSignature(null));
  }, [user?.has_signature]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await updateProfile({
        name: name.trim(),
        time_zone: timeZone || null,
        date_format: dateFormat || null,
        email_notifications: emails,
      });
      await refresh();
      setNotice("Your details were saved.");
    } catch (failure) {
      setError(errorText(failure, "Your details could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  async function chooseSignature(file: File | undefined) {
    if (!file) return;
    setSignatureBusy(true);
    setSignatureError("");
    try {
      const link = await uploadSignature(file);
      setSignature(link.url);
      await refresh();
    } catch (failure) {
      setSignatureError(
        errorText(failure, "The signature could not be uploaded."),
      );
    } finally {
      setSignatureBusy(false);
    }
  }

  async function dropSignature() {
    setSignatureBusy(true);
    setSignatureError("");
    try {
      await removeSignature();
      setSignature(null);
      await refresh();
    } catch (failure) {
      setSignatureError(
        errorText(failure, "The signature could not be removed."),
      );
    } finally {
      setSignatureBusy(false);
    }
  }

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Dashboard" }}
      eyebrow="ACCOUNT"
      title="My account"
      lead="You sign in with your company Microsoft account, so there is no IDMS password to manage."
    >
      {mode !== "enabled" || !user ? (
        <p className="admin-notice">
          Your account details appear once you are signed in.
        </p>
      ) : (
        <div className="account-grid">
          <form
            className="admin-card admin-form"
            onSubmit={save}
            aria-labelledby="profile-title"
          >
            <h2 id="profile-title">Your details</h2>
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
            <label htmlFor="account-name">Name</label>
            <input
              id="account-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={200}
              required
            />
            <label htmlFor="account-time-zone">Time zone</label>
            <select
              id="account-time-zone"
              value={timeZone}
              onChange={(event) => setTimeZone(event.target.value)}
            >
              <option value="">Use my browser's time zone</option>
              {timeZones(user.time_zone).map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
            <label htmlFor="account-date-format">Date format</label>
            <select
              id="account-date-format"
              value={dateFormat}
              onChange={(event) => setDateFormat(event.target.value)}
            >
              {dateFormats.map((format) => (
                <option key={format} value={format}>
                  {format || "Default"}
                </option>
              ))}
            </select>
            <label className="admin-check">
              <input
                type="checkbox"
                checked={emails}
                onChange={(event) => setEmails(event.target.checked)}
              />
              Send me email notifications
            </label>
            <button className="admin-primary" disabled={saving}>
              {saving ? "Saving…" : "Save details"}
            </button>
          </form>

          <section className="admin-card" aria-labelledby="who-title">
            <h2 id="who-title">Your access</h2>
            <dl className="account-details">
              <dt>Email</dt>
              <dd>{user.email}</dd>
              <dt>Role</dt>
              <dd>{user.role}</dd>
              <dt>Company</dt>
              <dd>{user.company_name ?? "—"}</dd>
              <dt>Location</dt>
              <dd>{user.location_name ?? "—"}</dd>
            </dl>
            <p className="admin-muted">
              Your email, role, company and location are set by your IDMS
              Admin.
            </p>

            <h2 id="signature-title">Signature</h2>
            {signatureError && (
              <p className="admin-notice admin-notice-error" role="alert">
                {signatureError}
              </p>
            )}
            {signature ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="account-signature"
                src={signature}
                alt="Your signature"
              />
            ) : (
              <p className="admin-muted">No signature uploaded yet.</p>
            )}
            <div className="account-signature-actions">
              <label className="button secondary">
                {signature ? "Replace signature" : "Upload signature"}
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  hidden
                  disabled={signatureBusy}
                  onChange={(event) => {
                    void chooseSignature(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </label>
              {signature && (
                <button
                  type="button"
                  className="secondary"
                  disabled={signatureBusy}
                  onClick={() => void dropSignature()}
                >
                  Remove
                </button>
              )}
            </div>
            <p className="admin-field-hint">A PNG or JPG image.</p>
          </section>
        </div>
      )}
    </PageFrame>
  );
}

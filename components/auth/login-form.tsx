"use client";

import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ApiError,
  checkSession,
  getProviders,
  login,
  microsoftStartUrl,
  safeNextPath,
} from "../../lib/auth/api";
import { PasswordInput } from "./password-input";

const notices: Record<string, string> = {
  expired: "Your session ended. Sign in again to continue where you left off.",
  "signed-out": "You have signed out.",
  "password-set": "Your password is set. Sign in with your new password.",
};

const ssoErrors: Record<string, string> = {
  sso_failed: "Microsoft sign-in did not complete. Try again.",
  sso_no_account:
    "Your Microsoft account is not registered in IDMS. Ask your IDMS admin to add you.",
  sso_inactive: "This account is deactivated. Contact your IDMS admin.",
};

function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "IDMS could not be reached. Check your connection and try again.";
  }
  if (error.code === "account_locked" || error.status === 423) {
    return "This account is locked after too many failed attempts. Try again later or ask your IDMS admin to unlock it.";
  }
  if (error.code === "account_inactive") {
    return "This account is deactivated. Contact your IDMS admin.";
  }
  if (error.code === "rate_limited" || error.status === 429) {
    return "Too many attempts. Wait a minute and try again.";
  }
  if (error.code === "invalid_credentials" || error.status === 401) {
    return "That email and password don't match. Check them and try again.";
  }
  if (error.status === 404) {
    return "Sign-in is not switched on for this server yet.";
  }
  if (error.status >= 500) {
    return "IDMS is temporarily unavailable. Try again in a moment.";
  }
  return error.message;
}

export function LoginForm() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const reason = params.get("reason");
  const ssoError = params.get("error");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(
    ssoError ? (ssoErrors[ssoError] ?? ssoErrors.sso_failed) : "",
  );
  const [microsoft, setMicrosoft] = useState(false);
  const [serverHasAuth, setServerHasAuth] = useState(true);
  // Until the page is interactive a click would do a plain form submit.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([checkSession(), getProviders()]).then(
      ([session, providers]) => {
        if (cancelled) return;
        if (session.kind === "signed-in") {
          window.location.replace(next);
          return;
        }
        setMicrosoft(Boolean(providers?.microsoft.enabled));
        setServerHasAuth(session.kind === "signed-out" || providers !== null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [next]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      window.location.assign(next);
    } catch (failure) {
      setError(loginErrorMessage(failure));
      setPassword("");
      setSubmitting(false);
    }
  }

  return (
    <>
      <h1 className="auth-title">Sign in to IDMS</h1>
      <p className="auth-subtitle">Use your work email and password.</p>

      {reason && notices[reason] && !error && (
        <p className="auth-notice" role="status">
          {notices[reason]}
        </p>
      )}
      {!serverHasAuth && (
        <p className="auth-notice auth-notice-warn" role="status">
          Sign-in is not switched on for this server yet.{" "}
          <a href="/dashboard">Continue to the workspace</a>
        </p>
      )}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}

      {microsoft && (
        <>
          <a className="auth-sso" href={microsoftStartUrl(next)}>
            <svg viewBox="0 0 21 21" aria-hidden="true">
              <rect x="1" y="1" width="9" height="9" fill="#f25022" />
              <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
              <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
              <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
            </svg>
            Sign in with Microsoft
          </a>
          <div className="auth-divider">
            <span>or use your IDMS password</span>
          </div>
        </>
      )}

      <form className="auth-form" onSubmit={submit} noValidate={false}>
        <label htmlFor="login-email">Work email</label>
        <input
          id="login-email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@company.com"
          required
          autoFocus
        />
        <div className="auth-label-row">
          <label htmlFor="login-password">Password</label>
          <a href="/forgot-password">Forgot password?</a>
        </div>
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          required
        />
        <button className="auth-submit" disabled={!ready || submitting}>
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="auth-foot">
        No account? Your IDMS admin sends you an invitation by email.
      </p>
    </>
  );
}

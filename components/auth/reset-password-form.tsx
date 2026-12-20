"use client";

import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ApiError,
  inspectPasswordToken,
  resetPassword,
} from "../../lib/auth/api";
import { minPasswordLength, type PasswordTokenInfo } from "../../types/auth";
import { PasswordInput } from "./password-input";
import { BackLink } from "../back-link";

export function ResetPasswordForm() {
  const params = useSearchParams();
  const [token] = useState(() => params.get("token") ?? "");
  const [info, setInfo] = useState<PasswordTokenInfo | null>(null);
  const [state, setState] = useState<
    "checking" | "ready" | "invalid" | "saving"
  >(token ? "checking" : "invalid");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    // Keep the one-time token out of the address bar and browser history.
    window.history.replaceState(null, "", window.location.pathname);
    let cancelled = false;
    inspectPasswordToken(token)
      .then((value) => {
        if (cancelled) return;
        setInfo(value);
        setState("ready");
      })
      .catch((failure) => {
        if (cancelled) return;
        if (failure instanceof ApiError && failure.status < 500) {
          setState("invalid");
        } else {
          // Could not check the link; still let the user try to save.
          setState("ready");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const tooShort = password.length > 0 && password.length < minPasswordLength;
  const mismatch = confirm.length > 0 && password !== confirm;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < minPasswordLength) {
      setError(`Use at least ${minPasswordLength} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setState("saving");
    try {
      await resetPassword(token, password);
      window.location.assign("/login?reason=password-set");
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        (failure.code === "invalid_token" ||
          failure.status === 410 ||
          failure.status === 404)
      ) {
        setState("invalid");
        return;
      }
      setState("ready");
      setError(
        failure instanceof ApiError && failure.status < 500
          ? failure.message
          : "Your password could not be saved. Try again in a moment.",
      );
    }
  }

  if (state === "checking") {
    return <p className="auth-subtitle">Checking your link…</p>;
  }

  if (state === "invalid") {
    return (
      <>
        <h1 className="auth-title">This link no longer works</h1>
        <p className="auth-subtitle">
          Password links can be used once and expire after a while. Request a
          new one, or ask your IDMS admin to send a new invitation.
        </p>
        <a className="auth-submit auth-link-button" href="/forgot-password">
          Request a new link
        </a>
        <p className="auth-foot">
          <BackLink href="/login">Back to sign in</BackLink>
        </p>
      </>
    );
  }

  const invite = info?.purpose === "invite";
  return (
    <>
      <h1 className="auth-title">
        {invite ? "Set up your IDMS account" : "Choose a new password"}
      </h1>
      <p className="auth-subtitle">
        {info ? (
          <>
            {invite ? `Welcome, ${info.name}. ` : ""}
            Signing in as <strong>{info.email}</strong>.
          </>
        ) : (
          "Choose the password you will use to sign in."
        )}
      </p>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      <form className="auth-form" onSubmit={submit}>
        <label htmlFor="new-password">New password</label>
        <PasswordInput
          id="new-password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          describedBy="password-rule"
          required
        />
        <p
          id="password-rule"
          className={
            tooShort ? "auth-field-hint auth-field-bad" : "auth-field-hint"
          }
        >
          At least {minPasswordLength} characters. A short sentence is easy to
          remember.
        </p>
        <label htmlFor="confirm-password">Confirm new password</label>
        <PasswordInput
          id="confirm-password"
          autoComplete="new-password"
          value={confirm}
          onChange={setConfirm}
          describedBy={mismatch ? "confirm-rule" : undefined}
          required
        />
        {mismatch && (
          <p id="confirm-rule" className="auth-field-hint auth-field-bad">
            The two passwords don&apos;t match yet.
          </p>
        )}
        <button className="auth-submit" disabled={state === "saving"}>
          {state === "saving"
            ? "Saving…"
            : invite
              ? "Create account"
              : "Save new password"}
        </button>
      </form>
    </>
  );
}

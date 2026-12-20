"use client";

import { FormEvent, useEffect, useState } from "react";
import { ApiError, forgotPassword } from "../../lib/auth/api";
import { BackLink } from "../back-link";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  // Until the page is interactive a click would do a plain form submit.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setState("sending");
    try {
      await forgotPassword(email.trim());
      setState("sent");
    } catch (failure) {
      setState("idle");
      setError(
        failure instanceof ApiError && failure.status === 429
          ? "Too many requests. Wait a few minutes and try again."
          : "The request could not be sent. Try again in a moment.",
      );
    }
  }

  if (state === "sent") {
    return (
      <>
        <h1 className="auth-title">Check your email</h1>
        <p className="auth-subtitle">
          If <strong>{email.trim()}</strong> belongs to an IDMS account, we have
          sent it a link to set a new password. The link works for one hour.
        </p>
        <p className="auth-hint">
          Nothing arrived? Check your junk folder, or ask your IDMS admin to
          send a reset link.
        </p>
        <a className="auth-submit auth-link-button" href="/login">
          Back to sign in
        </a>
      </>
    );
  }

  return (
    <>
      <h1 className="auth-title">Forgot your password?</h1>
      <p className="auth-subtitle">
        Enter your work email and we will send you a link to set a new one.
      </p>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      <form className="auth-form" onSubmit={submit}>
        <label htmlFor="forgot-email">Work email</label>
        <input
          id="forgot-email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@company.com"
          required
          autoFocus
        />
        <button
          className="auth-submit"
          disabled={!ready || state === "sending"}
        >
          {state === "sending" ? "Sending…" : "Send reset link"}
        </button>
      </form>
      <p className="auth-foot">
        <BackLink href="/login">Back to sign in</BackLink>
      </p>
    </>
  );
}

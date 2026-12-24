"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { checkSession, safeNextPath, signInUrl } from "../../lib/auth/api";

const notices: Record<string, string> = {
  expired: "Your session ended. Sign in again to continue where you left off.",
  "signed-out": "You have signed out of IDMS.",
};

/** Codes the API sends back as /login?error=<code> when sign-in fails. */
const signInErrors: Record<string, string> = {
  not_registered:
    "Your Microsoft account is not set up in IDMS yet. Ask your IDMS Admin to add you.",
  inactive: "Your IDMS account is deactivated. Contact your IDMS Admin.",
  wrong_tenant: "Sign in with your company Microsoft account.",
  sign_in_expired: "The sign-in took too long. Try again.",
  sign_in_failed: "Sign-in did not complete. Try again.",
};

export function LoginForm() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const reason = params.get("reason");
  const errorCode = params.get("error");
  const error = errorCode
    ? (signInErrors[errorCode] ?? signInErrors.sign_in_failed)
    : "";

  // Someone already signed in goes straight on.
  useEffect(() => {
    let cancelled = false;
    void checkSession().then((session) => {
      if (!cancelled && session.kind === "signed-in")
        window.location.replace(next);
    });
    return () => {
      cancelled = true;
    };
  }, [next]);

  return (
    <>
      <h1 className="auth-title">Sign in to IDMS</h1>
      <p className="auth-subtitle">Use your company Microsoft account.</p>

      {reason && notices[reason] && !error && (
        <p className="auth-notice" role="status">
          {notices[reason]}
        </p>
      )}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}

      {/* A plain link, not fetch: the answer is a redirect to Microsoft. */}
      <a className="auth-sso" href={signInUrl(next)}>
        <svg viewBox="0 0 21 21" aria-hidden="true">
          <rect x="1" y="1" width="9" height="9" fill="#f25022" />
          <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
          <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
          <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
        </svg>
        Sign in with Microsoft
      </a>
      <p className="auth-foot">
        No access yet? Your IDMS Admin adds you by your work email. Then you
        can sign in here.
      </p>
    </>
  );
}

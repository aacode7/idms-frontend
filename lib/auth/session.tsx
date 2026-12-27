"use client";

import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  canDo,
  type CurrentUser,
  type PermissionAction,
  type PermissionModule,
} from "../../types/auth";
import { setDatePreferences } from "../dates";
import { apiUrl, checkSession, logout } from "./api";

type AuthState = {
  /**
   * "checking": the first session check has not answered yet.
   * "enabled": this user is signed in.
   * "unavailable": the server could not be reached; pages show their own
   * errors and the server still decides every permission.
   */
  mode: "checking" | "enabled" | "unavailable";
  user: CurrentUser | null;
  /** Whether to show a control, e.g. can("projects", "create"). Pass the
   * project to check the person's role inside it. */
  can: (
    module: PermissionModule,
    action: PermissionAction,
    projectId?: string,
  ) => boolean;
  signOut: () => Promise<void>;
  /** Reads the signed-in person again, e.g. after a profile change. */
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  mode: "unavailable",
  user: null,
  can: () => true,
  signOut: async () => {},
  refresh: async () => {},
});

export const useAuth = () => useContext(AuthContext);

let leaving = false;

function goToLogin(reason?: "expired") {
  if (leaving) return;
  leaving = true;
  const params = new URLSearchParams({
    next: `${window.location.pathname}${window.location.search}`,
  });
  if (reason) params.set("reason", reason);
  window.location.assign(`/login?${params.toString()}`);
}

/** Same-origin API calls other than the auth endpoints themselves. */
function isProtectedApiCall(input: RequestInfo | URL): boolean {
  try {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(raw, window.location.href);
    const base = new URL(`${apiUrl}/`, window.location.href);
    return (
      url.origin === base.origin &&
      url.pathname.startsWith(base.pathname) &&
      !url.pathname.startsWith(`${base.pathname}auth/`)
    );
  } catch {
    return false;
  }
}

// Any API call answered with 401 means the session ended (timeout, sign-out
// elsewhere, deactivation). Send the user to sign in and bring them back to
// the same page afterwards. A server without sign-in never answers 401, so
// this changes nothing there. Installed once, when this module first loads in
// the browser, so it also sees the first requests a page makes.
if (typeof window !== "undefined") {
  const scope = window as unknown as Record<string, unknown>;
  if (!scope.__idmsSessionWatcher) {
    scope.__idmsSessionWatcher = true;
    const originalFetch = window.fetch;
    window.fetch = async function watchedFetch(input, init) {
      const response = await originalFetch(input, init);
      if (response.status === 401 && isProtectedApiCall(input)) {
        goToLogin("expired");
      }
      return response;
    };
  }
}

/**
 * Shows who is signed in and sends signed-out people to the login page. Pages
 * mount exactly as before; a cover hides them until the first check answers.
 * The server enforces every permission; this only decides what to show.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<
    "checking" | "enabled" | "unavailable" | "leaving"
  >("checking");
  const [user, setCurrent] = useState<CurrentUser | null>(null);
  const setUser = (person: CurrentUser) => {
    setDatePreferences(person); // before anything is drawn with them
    setCurrent(person);
  };

  useEffect(() => {
    let cancelled = false;
    void checkSession().then((result) => {
      if (cancelled) return;
      if (result.kind === "signed-in") {
        setUser(result.user);
        setStatus("enabled");
      } else if (result.kind === "signed-out") {
        setStatus("leaving");
        goToLogin();
      } else {
        setStatus("unavailable");
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A tab left open past the timeout: re-check when the user returns.
  useEffect(() => {
    if (status !== "enabled") return;
    const recheck = () => {
      if (document.visibilityState !== "visible") return;
      void checkSession().then((result) => {
        if (result.kind === "signed-out") goToLogin("expired");
        if (result.kind === "signed-in") setUser(result.user);
      });
    };
    document.addEventListener("visibilitychange", recheck);
    return () => document.removeEventListener("visibilitychange", recheck);
  }, [status]);

  const value = useMemo<AuthState>(
    () => ({
      mode:
        status === "enabled"
          ? "enabled"
          : status === "unavailable"
            ? "unavailable"
            : "checking",
      user,
      can: (module, action, projectId) =>
        status !== "enabled" ||
        (user !== null && canDo(user, module, action, projectId)),
      signOut: async () => {
        leaving = true;
        setStatus("leaving");
        try {
          await logout();
        } catch {
          // The cookie may already be gone; the login page is still right.
        }
        window.location.assign("/login?reason=signed-out");
      },
      refresh: async () => {
        const result = await checkSession();
        if (result.kind === "signed-in") setUser(result.user);
      },
    }),
    [status, user],
  );

  const covered = status === "checking" || status === "leaving";
  return (
    <AuthContext.Provider value={value}>
      {children}
      {covered && (
        <div className="auth-gate" aria-live="polite">
          <span className="auth-gate-mark" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="auth-gate-logo" src="/yokogawa-logo.svg" alt="Yokogawa" width={21} height={21} />
          </span>
          <p>
            {status === "leaving" ? "Redirecting to sign in…" : "Loading IDMS…"}
          </p>
        </div>
      )}
    </AuthContext.Provider>
  );
}

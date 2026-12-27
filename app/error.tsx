"use client";

import { useEffect } from "react";

/** Shown instead of an empty screen when a page breaks. What was saved is safe on the server. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="lost-page">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/yokogawa-logo.svg" alt="" width={44} height={44} />
      <h1>This page could not be shown</h1>
      <p>
        Something went wrong while showing it. What you saved is safe. Try again, and tell your IDMS Admin if it happens again.
      </p>
      <div>
        <button type="button" className="lost-main" onClick={reset}>
          Try again
        </button>
        <a href="/dashboard">Go to Home</a>
      </div>
    </main>
  );
}

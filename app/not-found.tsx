import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not found | IDMS" };

export default function NotFound() {
  return (
    <main className="lost-page">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/yokogawa-logo.svg" alt="" width={44} height={44} />
      <h1>This page does not exist</h1>
      <p>The address may be mistyped, or what was here has been moved or deleted.</p>
      <div>
        <a className="lost-main" href="/dashboard">
          Go to Home
        </a>
        <a href="/my-work">My work</a>
      </div>
    </main>
  );
}

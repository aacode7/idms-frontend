import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page">
      <aside className="auth-aside" aria-hidden="true">
        <div className="auth-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="auth-brand-logo" src="/yokogawa-logo.svg" alt="Yokogawa" width={21} height={21} />
          <span>
            <strong>IDMS</strong>
            <small>Document Composition Workspace</small>
          </span>
        </div>
        <div className="auth-aside-copy">
          <h2>Prepare engineering documents with your team.</h2>
          <ul>
            <li>Compose documents from approved templates</li>
            <li>Every revision is kept, with its comments and approvals</li>
            <li>Only the projects you belong to are visible</li>
          </ul>
        </div>
        <p className="auth-aside-foot">IDMS 2.0</p>
      </aside>
      <section className="auth-main">
        <div className="auth-card">{children}</div>
      </section>
    </main>
  );
}

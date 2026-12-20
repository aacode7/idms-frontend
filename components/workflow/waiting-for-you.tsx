"use client";

import { useEffect, useState } from "react";
import { getQueue } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import type { WorkflowPage } from "../../types/workflow";
import { formatDays, StageBadge } from "./common";

const SHOWN = 3;

/** Home card: documents the signed-in user holds, longest waiting first. Hidden when there are none. */
export function WaitingForYou() {
  const { mode } = useAuth();
  const [page, setPage] = useState<WorkflowPage | null>(null);

  useEffect(() => {
    if (mode !== "enabled") return;
    let cancelled = false;
    getQueue({ assigned_to_me: true, sort: "waiting", limit: SHOWN })
      .then((result) => {
        if (!cancelled) setPage(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mode]);

  // Hidden when nothing waits, or when the server's answer is not a queue page.
  if (!page || !Array.isArray(page.items) || page.items.length === 0) return null;
  return (
    <section className="wf-waiting" aria-labelledby="wf-waiting-title">
      <div className="wf-waiting-head">
        <h2 id="wf-waiting-title">Waiting for you</h2>
        <span className="admin-count">{page.total}</span>
        <a href="/my-work">See all →</a>
      </div>
      <ul>
        {page.items.map((item) => (
          <li key={item.document_id}>
            <a href={`/documents/${item.document_id}`}>
              <strong>{item.filename}</strong>
              <small>
                {item.project_name ?? "Project"} · waiting {formatDays(item.days_in_stage)}
                {item.unresolved_comments > 0 ? ` · ${item.unresolved_comments} unresolved comments` : ""}
              </small>
            </a>
            <StageBadge stage={item.stage} />
          </li>
        ))}
      </ul>
    </section>
  );
}

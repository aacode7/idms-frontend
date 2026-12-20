"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getQueue } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import { holderRole, type QueueQuery, type WorkflowPage } from "../../types/workflow";
import { errorText, PageFrame } from "../admin/page-frame";
import { formatDays, formatWhen, StageBadge } from "./common";

type TabKey = "mine" | "sent" | "review" | "approval" | "all";

const PAGE_SIZE = 50;

const tabs: { key: TabKey; label: string; query: QueueQuery; empty: string }[] = [
  {
    key: "mine",
    label: "Waiting for me",
    query: { assigned_to_me: true, sort: "waiting" },
    empty: "Nothing is waiting for you.",
  },
  {
    key: "sent",
    label: "Sent by me",
    query: { sent_by_me: true, sort: "waiting" },
    empty: "Nothing you sent is waiting with someone else.",
  },
  {
    key: "review",
    label: "Review queue",
    query: { stage: ["review"], sort: "waiting" },
    empty: "No document is in review.",
  },
  {
    key: "approval",
    label: "Approval queue",
    query: { stage: ["approval"], sort: "waiting" },
    empty: "No document is waiting for approval.",
  },
  {
    key: "all",
    label: "All documents",
    query: { sort: "updated" },
    empty: "No merged documents in your projects yet.",
  },
];

/** My Work and the review / approval queues (FRS 3.7-3.9), across the projects the user can see. */
export function MyWork() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const requested = params.get("tab");
  const tab = tabs.find((item) => item.key === requested) ?? tabs[0];
  const [page, setPage] = useState<WorkflowPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => setOffset(0), [tab.key]);

  useEffect(() => {
    let cancelled = false;
    setPage(null);
    setError("");
    getQueue({ ...tab.query, limit: PAGE_SIZE, offset })
      .then((result) => {
        if (!cancelled) setPage(result);
      })
      .catch((failure) => {
        if (!cancelled) setError(errorText(failure, "Your work could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [tab, offset]);

  const last = page ? Math.min(page.offset + page.items.length, page.total) : 0;

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="MY WORK"
      title="Documents in the workflow"
      lead="Merged documents move from Editing to Review, Approval and Finalized. The longest waiting are listed first."
    >
      <div className="wf-tabs" role="tablist" aria-label="Queues">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={item.key === tab.key}
            className={item.key === tab.key ? "wf-tab-on" : ""}
            onClick={() => router.replace(`/my-work?tab=${item.key}`, { scroll: false })}
          >
            {item.label}
          </button>
        ))}
      </div>

      <section className="admin-card" role="tabpanel" aria-label={tab.label}>
        {error && (
          <p className="admin-notice admin-notice-error" role="alert">
            {error}
          </p>
        )}
        {!error && !page && <p className="admin-muted">Loading…</p>}
        {page && page.total === 0 && <p className="admin-muted">{tab.empty}</p>}
        {page && page.total > 0 && (
          <>
            <table className="admin-table wf-queue">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Stage</th>
                  <th scope="col">With</th>
                  <th scope="col">Waiting</th>
                  <th scope="col">Comments</th>
                  <th scope="col">Last change</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((item) => (
                  <tr key={item.document_id}>
                    <td>
                      <a className="wf-doc-link" href={`/documents/${item.document_id}`}>
                        {item.filename}
                      </a>
                      <small>{item.project_name ?? "Project"}</small>
                    </td>
                    <td>
                      <StageBadge stage={item.stage} />
                    </td>
                    <td>
                      {item.stage === "finalized"
                        ? "—"
                        : (item.assignee_name ?? `Any ${holderRole[item.stage]}`)}
                      {item.assignee_id && item.assignee_id === user?.id && <span className="admin-you">You</span>}
                    </td>
                    <td className="wf-nowrap">{item.stage === "finalized" ? "—" : formatDays(item.days_in_stage)}</td>
                    <td>{item.unresolved_comments > 0 ? `${item.unresolved_comments} unresolved` : "—"}</td>
                    <td className="wf-nowrap">{formatWhen(item.updated_at ?? item.stage_entered_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {page.total > PAGE_SIZE && (
              <div className="wf-pager">
                <span className="admin-muted">
                  {page.offset + 1}–{last} of {page.total}
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={page.offset === 0}
                  onClick={() => setOffset(Math.max(0, page.offset - PAGE_SIZE))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={last >= page.total}
                  onClick={() => setOffset(page.offset + PAGE_SIZE)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </PageFrame>
  );
}

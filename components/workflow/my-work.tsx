"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { listProjects } from "../../lib/api/projects";
import { getQueue } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import type { Project } from "../../types/contracts";
import {
  holderRole,
  type QueueQuery,
  type QueueSort,
  type WorkflowPage,
  type WorkflowState,
} from "../../types/workflow";
import { errorText, PageFrame } from "../admin/page-frame";
import { DataTable, useTableSort, type Column } from "../data-table";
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
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  // Sorting is done by the server because the list is paged.
  const { sort, setSort, ready } = useTableSort("my-work");

  useEffect(() => setOffset(0), [tab.key, projectId, sort]);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setPage(null);
    setError("");
    getQueue({
      ...tab.query,
      ...(sort ? serverOrder(sort.key as QueueSort, sort.order) : {}),
      ...(projectId ? { project_id: projectId } : {}),
      limit: PAGE_SIZE,
      offset,
    })
      .then((result) => {
        if (!cancelled) setPage(result);
      })
      .catch((failure) => {
        if (!cancelled) setError(errorText(failure, "Your work could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [tab, offset, sort, projectId, ready]);

  const last = page ? Math.min(page.offset + page.items.length, page.total) : 0;
  const columns: Column<WorkflowState>[] = [
    {
      key: "document",
      label: "Document",
      required: true,
      serverSortable: true,
      render: (item) => (
        <a className="wf-doc-link" href={`/documents/${item.document_id}`}>
          {item.filename}
        </a>
      ),
    },
    {
      key: "project",
      label: "Project",
      serverSortable: true,
      render: (item) => item.project_name ?? "—",
    },
    { key: "yokogawa", label: "Yokogawa no.", defaultHidden: true, render: (item) => item.yokogawa_number || "—" },
    { key: "purchaser", label: "Purchaser no.", defaultHidden: true, render: (item) => item.purchaser_number || "—" },
    { key: "stage", label: "Stage", serverSortable: true, render: (item) => <StageBadge stage={item.stage} /> },
    {
      key: "with",
      label: "With",
      serverSortable: true,
      render: (item) => (
        <>
          {item.stage === "finalized" ? "—" : (item.assignee_name ?? `Any ${holderRole[item.stage]}`)}
          {item.assignee_id && item.assignee_id === user?.id && <span className="admin-you">You</span>}
        </>
      ),
    },
    {
      key: "waiting",
      label: "Waiting",
      serverSortable: true,
      firstOrder: "desc",
      className: "wf-nowrap",
      render: (item) => (item.stage === "finalized" ? "—" : formatDays(item.days_in_stage)),
    },
    {
      key: "comments",
      label: "Comments",
      render: (item) => (item.unresolved_comments > 0 ? `${item.unresolved_comments} unresolved` : "—"),
    },
    {
      key: "updated",
      label: "Last change",
      serverSortable: true,
      firstOrder: "desc",
      className: "wf-nowrap",
      render: (item) => formatWhen(item.updated_at ?? item.stage_entered_at),
    },
  ];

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
        {page && (
          <DataTable
            id="my-work"
            label={tab.label}
            className="wf-queue"
            columns={columns}
            rows={page.items}
            rowKey={(item) => item.document_id}
            emptyText={projectId ? "Nothing here for this project." : tab.empty}
            sort={sort}
            onSort={setSort}
            toolbar={
              projects.length > 1 && (
                <select
                  className="data-table-filter"
                  aria-label="Filter by project"
                  value={projectId}
                  onChange={(event) => setProjectId(event.target.value)}
                >
                  <option value="">Project: all</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              )
            }
            footer={
              page.total > PAGE_SIZE && (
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
              )
            }
          />
        )}
      </section>
    </PageFrame>
  );
}

/** "Waiting" counts days: most days first is the server's "waiting" ascending (oldest entry first). */
function serverOrder(sort: QueueSort, order: "asc" | "desc"): Pick<QueueQuery, "sort" | "order"> {
  if (sort === "waiting") return { sort, order: order === "desc" ? "asc" : "desc" };
  return { sort, order };
}

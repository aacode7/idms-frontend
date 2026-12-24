"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { listWorkflowQueue } from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import { listProjects } from "../../lib/api/legacy-projects";
import {
  describeQuery,
  dueLabels,
  dueState,
  filterItems,
  matchesQuery,
  parseDocumentQuery,
} from "../../lib/dashboard";
import type { Project } from "../../types/contracts";
import {
  stageLabels,
  statusLabels,
  type WorkflowItem,
} from "../../types/workflow";
import { AppBar } from "../app-bar";

type SortKey =
  | "filename"
  | "project_name"
  | "stage"
  | "assignee_name"
  | "days_in_stage"
  | "planned"
  | "updated_at";

const STAGE_ORDER = {
  editing: 0,
  review: 1,
  approval: 2,
  approved: 3,
  finalized: 4,
};

/** The filtered document list a dashboard widget opens (FRS 4.1). */
export function DocumentList() {
  const params = useSearchParams();
  const { user } = useAuth();
  const { filters, query } = useMemo(
    () => parseDocumentQuery(new URLSearchParams(params.toString())),
    [params],
  );
  const [items, setItems] = useState<WorkflowItem[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: "updated_at",
    desc: true,
  });

  useEffect(() => {
    listWorkflowQueue()
      .then(setItems)
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not load documents.",
        ),
      );
    listProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, []);

  const rows = useMemo(() => {
    if (!items) return [];
    const term = search.trim().toLowerCase();
    const list = filterItems(items, projects, filters).filter(
      (item) =>
        matchesQuery(item, query, user?.id ?? null) &&
        (!term ||
          item.filename.toLowerCase().includes(term) ||
          item.project_name.toLowerCase().includes(term) ||
          (item.assignee_name ?? "").toLowerCase().includes(term)),
    );
    const value = (item: WorkflowItem): string | number => {
      switch (sort.key) {
        case "stage":
          return STAGE_ORDER[item.stage];
        case "days_in_stage":
          return item.days_in_stage;
        case "planned":
          return item.planned_submission_date ?? "9999";
        case "assignee_name":
          return (item.assignee_name ?? "").toLowerCase();
        case "updated_at":
          return item.updated_at;
        default:
          return String(item[sort.key]).toLowerCase();
      }
    };
    return [...list].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const order = x < y ? -1 : x > y ? 1 : 0;
      return sort.desc ? -order : order;
    });
  }, [items, projects, filters, query, user, search, sort]);

  const assigneeName = items?.find(
    (item) => item.assignee_id === query.assignee,
  )?.assignee_name;
  const chips = [
    ...describeQuery(query, { assignee: assigneeName ?? undefined }),
    ...(filters.customerType ? [`Customer Type: ${filters.customerType}`] : []),
    ...(filters.projectId
      ? [
          `Project: ${projects.find((project) => project.id === filters.projectId)?.name ?? "selected"}`,
        ]
      : []),
    ...(filters.from || filters.to
      ? [`Updated ${filters.from || "…"} to ${filters.to || "…"}`]
      : []),
  ];

  const header = (key: SortKey, label: string) => (
    <th
      scope="col"
      aria-sort={
        sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"
      }
    >
      <button
        type="button"
        className="doclist-sort"
        onClick={() =>
          setSort((current) => ({
            key,
            desc:
              current.key === key
                ? !current.desc
                : key === "updated_at" || key === "days_in_stage",
          }))
        }
      >
        {label}
        <span aria-hidden="true">
          {sort.key === key ? (sort.desc ? "↓" : "↑") : "↕"}
        </span>
      </button>
    </th>
  );

  return (
    <main className="home insights-page">
      <AppBar />
      <div className="insights-body">
        <a className="admin-back" href="/overview">
          ← Dashboard
        </a>
        <header className="insights-head">
          <div>
            <p className="insights-eyebrow">Documents</p>
            <h1>Document list</h1>
            <p className="insights-lead">
              {items
                ? `${rows.length} of ${items.length} documents in the workflow`
                : "Loading documents…"}
            </p>
          </div>
        </header>

        <section className="insights-card insights-card-wide doclist-card">
          <div className="doclist-toolbar">
            <input
              type="search"
              placeholder="Search document, project or person…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search documents"
            />
            {chips.length > 0 && (
              <div className="doclist-chips">
                {chips.map((chip) => (
                  <span key={chip}>{chip}</span>
                ))}
                <a href="/documents">Clear filters</a>
              </div>
            )}
          </div>
          {error ? (
            <p className="insights-error" role="alert">
              {error}
            </p>
          ) : !items ? (
            <div className="insights-skeleton" aria-label="Loading" />
          ) : rows.length === 0 ? (
            <p className="viz-empty">No documents match these filters.</p>
          ) : (
            <div className="doclist-scroll">
              <table className="doclist-table">
                <thead>
                  <tr>
                    {header("filename", "Document")}
                    {header("project_name", "Project")}
                    {header("stage", "Stage")}
                    <th scope="col">Status</th>
                    {header("assignee_name", "With")}
                    {header("days_in_stage", "Days in stage")}
                    {header("planned", "Planned submission")}
                    {header("updated_at", "Updated")}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => {
                    const due = dueState(item);
                    return (
                      <tr
                        key={item.document_id}
                        className={due === "overdue" ? "is-overdue" : undefined}
                      >
                        <td>
                          <a href={`/projects/${item.project_id}`}>
                            {item.filename}
                          </a>
                        </td>
                        <td>{item.project_name}</td>
                        <td>
                          <span
                            className={`doclist-stage doclist-stage-${item.stage}`}
                          >
                            {stageLabels[item.stage]}
                          </span>
                        </td>
                        <td>{statusLabels[item.status]}</td>
                        <td>{item.assignee_name ?? "—"}</td>
                        <td>{item.days_in_stage}</td>
                        <td>
                          {item.planned_submission_date
                            ? new Date(
                                `${item.planned_submission_date.slice(0, 10)}T00:00:00`,
                              ).toLocaleDateString("en", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })
                            : "—"}
                          {due === "overdue" || due === "missed" ? (
                            <span className="doclist-due">
                              {dueLabels[due]}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          {new Date(item.updated_at).toLocaleDateString("en", {
                            day: "numeric",
                            month: "short",
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { listProjects } from "../../lib/api/projects";
import type { Project } from "../../types/contracts";
import { useAuth } from "../../lib/auth/session";
import { AppBar } from "../app-bar";
import { BackLink } from "../back-link";
import { DashboardIcon } from "../dashboard-icon";
import { ProjectList } from "./project-list";

type Sort = "recent" | "name" | "documents";

const sorts: { value: Sort; label: string }[] = [
  { value: "recent", label: "Recently created" },
  { value: "name", label: "Name A–Z" },
  { value: "documents", label: "Most documents" },
];

const byName = (a: Project, b: Project) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });

function sorted(projects: Project[], sort: Sort) {
  const list = [...projects];
  if (sort === "name") return list.sort(byName);
  if (sort === "documents") {
    return list.sort((a, b) => b.document_count - a.document_count || byName(a, b));
  }
  return list.sort((a, b) => b.created_at.localeCompare(a.created_at) || byName(a, b));
}

/** All workspaces (/projects): every project the user can open, with search and sort. */
export function AllProjects() {
  const { can } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [message, setMessage] = useState("");

  async function load() {
    setState("loading");
    try {
      setProjects(await listProjects());
      setState("ready");
    } catch {
      setState("error");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matching = words.length
      ? projects.filter((project) => {
          const text = `${project.name} ${project.description ?? ""}`.toLowerCase();
          return words.every((word) => text.includes(word));
        })
      : projects;
    return sorted(matching, sort);
  }, [projects, query, sort]);

  function projectDeleted(deleted: Project) {
    setProjects((current) => current.filter((project) => project.id !== deleted.id));
    setMessage(`“${deleted.name}” and all of its files were permanently deleted.`);
  }

  const total = projects.length;

  return (
    <main className="home all-projects">
      <AppBar />
      <div className="home-body all-projects-body">
        <BackLink href="/dashboard">Back to dashboard</BackLink>
        <header className="all-projects-head">
          <div>
            <h1>All workspaces</h1>
            <p>
              {state === "ready"
                ? `${total} ${total === 1 ? "workspace" : "workspaces"} you can open`
                : "Every project you are a member of"}
            </p>
          </div>
          {can("projects.create") && (
            <a className="home-btn home-btn-primary" href="/dashboard#project-name">
              <span aria-hidden="true">＋</span> New project
            </a>
          )}
        </header>

        <section className="dashboard-recent all-projects-panel" aria-label="Workspaces">
          <div className="all-projects-tools">
            <label className="all-projects-search">
              <DashboardIcon name="search" />
              <span className="visually-hidden">Search workspaces</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by name or description"
                disabled={state !== "ready" || total === 0}
              />
            </label>
            <label className="all-projects-sort">
              <span>Sort</span>
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as Sort)}
                disabled={state !== "ready" || total === 0}
              >
                {sorts.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {message && (
            <p className="home-note" role="status">
              {message}
            </p>
          )}

          {state === "loading" && <p className="muted">Loading workspaces…</p>}
          {state === "error" && (
            <div className="home-empty" role="alert">
              <strong>Workspaces could not be loaded</strong>
              <p>The IDMS API did not answer. Check your connection and try again.</p>
              <button type="button" className="home-btn home-btn-soft" onClick={() => void load()}>
                Try again
              </button>
            </div>
          )}
          {state === "ready" && total === 0 && (
            <div className="home-empty">
              <span className="home-empty-icon">
                <DashboardIcon name="folder" />
              </span>
              <strong>No projects yet</strong>
              <p>
                {can("projects.create")
                  ? "Create a project on the dashboard to begin composing a document."
                  : "You are not a member of any project yet. When someone adds you to a project, it appears here."}
              </p>
            </div>
          )}
          {state === "ready" && total > 0 && visible.length === 0 && (
            <div className="home-empty">
              <strong>No workspaces match “{query.trim()}”</strong>
              <p>Try another word, or clear the search.</p>
              <button type="button" className="home-btn home-btn-soft" onClick={() => setQuery("")}>
                Clear search
              </button>
            </div>
          )}
          {state === "ready" && visible.length > 0 && (
            <>
              {query.trim() && (
                <p className="all-projects-count" role="status">
                  {visible.length} of {total} {total === 1 ? "workspace" : "workspaces"}
                </p>
              )}
              <ProjectList
                projects={visible}
                onDeleted={projectDeleted}
                onDeleteOpened={() => setMessage("")}
              />
            </>
          )}
        </section>
      </div>
    </main>
  );
}

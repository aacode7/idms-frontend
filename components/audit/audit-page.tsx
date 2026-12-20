"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { listProjects } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import type { Project } from "../../types/contracts";
import { auditActionLabels, type AuditQuery } from "../../types/workflow";
import { PageFrame } from "../admin/page-frame";
import { AuditList } from "./audit-list";

/** Local calendar day as an ISO instant: start of `from`, end of `to`. */
const dayStart = (day: string) => new Date(`${day}T00:00:00`).toISOString();
const dayEnd = (day: string) => new Date(`${day}T23:59:59.999`).toISOString();

/** Audit trail (FRS 3.2). Admin: everything. Project Manager: the projects they manage. */
export function AuditPage() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applied, setApplied] = useState<Omit<AuditQuery, "limit" | "offset">>({});
  const [formError, setFormError] = useState("");

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, []);

  const isAdmin = user?.role === "admin";
  // A PM's log covers the projects where their role may read the audit trail.
  const choosable = useMemo(
    () =>
      projects.filter(
        (project) =>
          isAdmin ||
          (project.permissions
            ? project.permissions.includes("audit.read")
            : project.my_role === "project_manager"),
      ),
    [projects, isAdmin],
  );
  const projectNames = useMemo(
    () => Object.fromEntries(projects.map((project) => [project.id, project.name])),
    [projects],
  );

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (from && to && from > to) {
      setFormError("The start date must be before the end date.");
      return;
    }
    setFormError("");
    setApplied({
      ...(projectId ? { project_id: projectId } : {}),
      ...(action ? { action } : {}),
      ...(actor.trim() ? { actor: actor.trim() } : {}),
      ...(from ? { from: dayStart(from) } : {}),
      ...(to ? { to: dayEnd(to) } : {}),
    });
  }

  function clear() {
    setProjectId("");
    setAction("");
    setActor("");
    setFrom("");
    setTo("");
    setFormError("");
    setApplied({});
  }

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="AUDIT TRAIL"
      title="Activity"
      lead={
        isAdmin
          ? "Everything people did in IDMS, newest first. Entries cannot be changed or deleted."
          : "What people did in the projects you manage, newest first. Entries cannot be changed or deleted."
      }
    >
      <form className="admin-card wf-audit-filters" onSubmit={apply}>
        <label className="wf-field">
          <span>Project</span>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">{isAdmin ? "All projects" : "All my projects"}</option>
            {choosable.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="wf-field">
          <span>Action</span>
          <select value={action} onChange={(event) => setAction(event.target.value)}>
            <option value="">All actions</option>
            {Object.entries(auditActionLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="wf-field">
          <span>Person</span>
          <input value={actor} onChange={(event) => setActor(event.target.value)} placeholder="Full name" />
        </label>
        <label className="wf-field">
          <span>From</span>
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="wf-field">
          <span>To</span>
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
        <div className="wf-audit-filter-actions">
          <button className="admin-primary" type="submit">
            Apply
          </button>
          <button className="secondary" type="button" onClick={clear}>
            Clear
          </button>
        </div>
        {formError && (
          <p className="delete-error" role="alert">
            {formError}
          </p>
        )}
      </form>

      <section className="admin-card" aria-label="Audit events">
        <AuditList filters={applied} showProject projectNames={projectNames} />
      </section>
    </PageFrame>
  );
}

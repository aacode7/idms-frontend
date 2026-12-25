"use client";

import { closedReason, closedText, type Project } from "../../lib/api/projects";

/** Why a project cannot be changed, and gentle team warnings that never block. */
export function ProjectNotices({ project, warnings = true }: { project: Project | null; warnings?: boolean }) {
  if (!project) return null;
  const reason = closedReason(project);
  const list = warnings ? project.team_warnings ?? [] : [];
  return (
    <>
      {reason && reason !== "archived" && (
        <p className="admin-notice project-closed-banner" role="status">
          {closedText(reason)}
        </p>
      )}
      {list.length > 0 && (
        <div className="admin-notice project-team-warnings" role="note" aria-label="Team notes">
          <ul>
            {list.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

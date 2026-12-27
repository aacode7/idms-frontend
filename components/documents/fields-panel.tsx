"use client";

import type { FieldReport } from "../../lib/api/documents";

const places = { document: "in the text", cover: "on the cover sheet" };

/** The template names of the final file and what IDMS put there (FRS 3.4, 3.7). */
export function FieldsPanel({ report, projectHref }: { report: FieldReport | null; projectHref: string | null }) {
  if (!report) return <p className="admin-muted">Open the whole document to see its values.</p>;
  const empty = report.fields.filter((field) => !field.value);
  const filled = report.fields.filter((field) => field.value);
  const rows = (fields: typeof filled) =>
    fields.map((field) => (
      <li key={field.name} className={field.value ? undefined : "is-empty"}>
        <small>
          {field.name}, {field.in.map((place) => places[place]).join(" and ")}
        </small>
        <strong>{field.value || "Still empty"}</strong>
      </li>
    ));
  return (
    <div className="ws-fields">
      {!report.filling && (
        <p className="admin-notice">Filling in values is switched off for this document, so the names in its text stay as written.</p>
      )}
      {report.fields.length === 0 ? (
        <p className="admin-muted">This document has no places for IDMS to fill in.</p>
      ) : (
        <>
          <p className="admin-muted">
            {empty.length
              ? `${empty.length} of ${report.fields.length} values are still empty.`
              : `${report.fields.length === 1 ? "The value is" : `All ${report.fields.length} values are`} filled in.`}
          </p>
          <ul aria-label="Values in the document">
            {rows(empty)}
            {rows(filled)}
          </ul>
        </>
      )}
      <p className="admin-muted">
        Values come from the {projectHref ? <a href={projectHref}>project details</a> : "project details"}, the document numbers and the people in the
        workflow.
      </p>
      {report.unknown.length > 0 && (
        <details>
          <summary>Left as written ({report.unknown.length})</summary>
          <p className="admin-muted">These are in brackets too, but IDMS has no value with this name.</p>
          <ul aria-label="Left as written">
            {report.unknown.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import type { Change, Comparison } from "../../lib/api/documents";

const LIMIT = 200;
const ACTIONS: Record<string, string> = { modified: "Changed", changed: "Changed", added: "New", deleted: "Removed" };
const KINDS: Record<string, string> = {
  text: "Text",
  paragraph: "Text",
  table: "Table",
  "table row": "Table row",
  "table cell": "Table cell",
  header: "Header",
  footer: "Footer",
  objects: "Picture or object",
};
const FORMATS: [RegExp, string][] = [
  [/highlight/, "highlight"],
  [/rFonts/, "font"],
  [/w:szC?s?\//, "text size"],
  [/w:b(Cs)?(\/|$)/, "bold"],
  [/w:i(Cs)?(\/|$)/, "italic"],
  [/w:u(\/|$)/, "underline"],
  [/w:color/, "text colour"],
  [/w:shd/, "background"],
  [/w:pStyle|w:rStyle|w:tblStyle/, "style"],
  [/w:numPr/, "numbering"],
  [/w:jc|w:ind\/|w:spacing|w:tabs/, "alignment or spacing"],
  [/w:tcPr|w:tblPr|w:trPr|w:tblGrid/, "table layout"],
];

/** "Section Alarm list / block 12 / row 2" → "Alarm list". */
const sectionOf = (location: string) =>
  location.split(/ \/ (?:block|table|row) /)[0].replace(/^Section /, "").replace("Document front matter", "Front matter");

const lines = (value: unknown): string =>
  value === null || value === undefined
    ? ""
    : typeof value === "string"
      ? value
      : Array.isArray(value)
        ? value.map((item) => (/image/.test(String(item)) ? "Picture" : "Embedded object")).join("\n")
        : JSON.stringify(value);

type Edit = { before: string; after: string; before_at?: number; after_at?: number };

/** The text with its changed words marked. */
function Marked({ change, side }: { change: Change; side: "before" | "after" }) {
  const text = lines(change[side]);
  if (!text.trim()) return <span className="admin-muted">{change.kind === "objects" ? "None" : "—"}</span>;
  const Mark = side === "before" ? "del" : "ins";
  const edits = ((change.edits as Edit[] | undefined) ?? []).filter((edit) => edit[side] && edit[`${side}_at`] !== undefined);
  if (change.action === "added" || change.action === "deleted") return <Mark>{text}</Mark>;
  const parts = [];
  let end = 0;
  for (const edit of edits) {
    const at = edit[`${side}_at`] as number;
    parts.push(text.slice(end, at), <Mark key={at}>{text.slice(at, at + edit[side].length)}</Mark>);
    end = at + edit[side].length;
  }
  return (
    <>
      {parts}
      {text.slice(end)}
    </>
  );
}

const isContent = (change: Change) =>
  change.kind in KINDS && (change.kind === "objects" || lines(change.before).trim() !== lines(change.after).trim());

/** The sections whose look changed, with what changed in plain words. */
function formatting(changes: Change[]) {
  const sections = new Map<string, Set<string>>();
  for (const change of changes) {
    const where = /^(word\/|docProps|custom)/.test(change.location) ? "Styles of the whole document" : sectionOf(change.location);
    const found = sections.get(where) ?? new Set<string>();
    const properties = ((change.property_changes as { property: string }[] | undefined) ?? []).map((row) => row.property);
    const names = FORMATS.filter(([pattern]) => properties.some((property) => pattern.test(property))).map(([, name]) => name);
    for (const name of names.length ? names : ["layout"]) found.add(name);
    sections.set(where, found);
  }
  return [...sections].map(([where, names]) => ({ where, names: [...names].join(", ") }));
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;

export function ComparisonView({ comparison }: { comparison: Comparison }) {
  const [showDiff, setShowDiff] = useState(false);
  const { from_revision: from, to_revision: to } = comparison;
  if (!comparison.changed)
    return (
      <p className="map-check-ok" role="status">
        Rev {from} and Rev {to} have the same content.
      </p>
    );
  const content = comparison.changes.filter(isContent);
  const look = formatting(comparison.changes.filter((change) => !isContent(change)));
  const highlighted = comparison.highlight_sections ?? 0;
  return (
    <div className="doc-changes">
      <p role="status">
        <strong>{content.length ? count(content.length, "change") : "No change in the text"}</strong> from Rev {from} to Rev {to}
        {content.length > LIMIT && `. The first ${LIMIT} are shown.`}
      </p>
      {content.length > 0 && (
        <table className="admin-table doc-compare-table">
          <thead>
            <tr>
              <th scope="col">Section</th>
              <th scope="col">Rev {from}</th>
              <th scope="col">Rev {to}</th>
            </tr>
          </thead>
          <tbody>
            {content.slice(0, LIMIT).map((change, index) => (
              <tr key={index}>
                <td>
                  <strong>{sectionOf(change.location)}</strong>
                  <span className={`doc-change doc-change-${change.action}`}>{ACTIONS[change.action] ?? change.action}</span>{" "}
                  <span className="admin-muted">{KINDS[change.kind]}</span>
                </td>
                <td className="doc-change-text">
                  <Marked change={change} side="before" />
                </td>
                <td className="doc-change-text">
                  <Marked change={change} side="after" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {highlighted > 0 && (
        <p className="admin-muted">Only the highlighting is different in {count(highlighted, "other section")}.</p>
      )}
      {look.length > 0 && (
        <details className="doc-formatting">
          <summary>Formatting also changed in {count(look.length, "section")}</summary>
          <ul>
            {look.map((row) => (
              <li key={row.where}>
                <strong>{row.where}</strong>: {row.names}
              </li>
            ))}
          </ul>
        </details>
      )}
      {comparison.diff.length > 0 && (
        <>
          <button type="button" className="admin-link" onClick={() => setShowDiff(!showDiff)}>
            {showDiff ? "Hide the text diff" : "Show the text diff"}
          </button>
          {showDiff && (
            <pre className="doc-diff">
              {comparison.diff.map((line, index) => (
                <span
                  key={index}
                  className={line.startsWith("+") ? "doc-diff-add" : line.startsWith("-") ? "doc-diff-del" : undefined}
                >
                  {line}
                  {"\n"}
                </span>
              ))}
            </pre>
          )}
        </>
      )}
    </div>
  );
}

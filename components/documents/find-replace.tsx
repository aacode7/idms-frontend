"use client";

import { FormEvent, useState } from "react";
import { errorText } from "../../lib/api/client";
import { replaceInRevision, searchRevision, type SearchResult } from "../../lib/api/sections";

/** Finds text in every section, and replaces it for the Editor (FRS 3.7). */
export function FindReplace({
  revisionId,
  canReplace,
  onOpen,
  beforeReplace,
  onReplaced,
}: {
  revisionId: string;
  canReplace: boolean;
  onOpen: (sectionId: string) => void;
  /** Closes and saves the open section: an open one cannot be replaced in. */
  beforeReplace: () => Promise<void>;
  onReplaced: () => void;
}) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"find" | "replace" | null>(null);
  const [error, setError] = useState("");
  const options = { query: query.trim(), match_case: matchCase, whole_word: wholeWord };

  async function run(kind: "find" | "replace", work: () => Promise<void>, fallback: string) {
    if (!options.query) return;
    setBusy(kind);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure, fallback));
    } finally {
      setBusy(null);
    }
  }

  const find = (event: FormEvent) => {
    event.preventDefault();
    void run("find", async () => setResult(await searchRevision(revisionId, options)), "The search failed.");
  };

  const replace = () =>
    run(
      "replace",
      async () => {
        await beforeReplace();
        const done = await replaceInRevision(revisionId, { ...options, replacement });
        setMessage(
          `${done.replaced} ${done.replaced === 1 ? "match was" : "matches were"} replaced.` +
            (done.skipped.length ? ` Skipped because they are open: ${done.skipped.map((item) => item.title).join(", ")}.` : ""),
        );
        setResult(null);
        onReplaced();
      },
      "The text could not be replaced.",
    );

  return (
    <form className="ws-find" onSubmit={find} aria-label="Find in the document">
      <label>
        Find
        <input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={200} required autoFocus />
      </label>
      {canReplace && (
        <label>
          Replace with
          <input value={replacement} onChange={(event) => setReplacement(event.target.value)} maxLength={2000} />
        </label>
      )}
      <div className="ws-find-options">
        <label className="admin-check">
          <input type="checkbox" checked={matchCase} onChange={(event) => setMatchCase(event.target.checked)} />
          Match case
        </label>
        <label className="admin-check">
          <input type="checkbox" checked={wholeWord} onChange={(event) => setWholeWord(event.target.checked)} />
          Whole word
        </label>
      </div>
      <div className="ws-find-buttons">
        <button className={canReplace ? "secondary" : "admin-primary"} disabled={busy !== null}>
          {busy === "find" ? "Finding…" : "Find"}
        </button>
        {canReplace && (
          <button type="button" className="admin-primary" disabled={busy !== null || !options.query || !replacement} onClick={() => void replace()}>
            {busy === "replace" ? "Replacing…" : "Replace all"}
          </button>
        )}
      </div>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="admin-notice admin-notice-ok" role="status">
          {message}
        </p>
      )}
      {result && (
        <div className="ws-results" role="status">
          <strong>
            {result.total} {result.total === 1 ? "match" : "matches"}
            {result.total ? ` in ${result.sections.length} ${result.sections.length === 1 ? "section" : "sections"}` : ""}
          </strong>
          <ul>
            {result.sections.map((item) => (
              <li key={item.section_id}>
                <button type="button" onClick={() => onOpen(item.section_id)}>
                  <span>
                    {item.title.replace(/\t/g, " ")} <b>{item.total}</b>
                  </span>
                  {item.matches.slice(0, 2).map((match, index) => (
                    <small key={index}>
                      {match.before}
                      <mark>{match.text}</mark>
                      {match.after}
                    </small>
                  ))}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

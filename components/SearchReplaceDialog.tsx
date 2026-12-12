"use client";

import { useEffect, useRef, useState } from "react";

type Match = {
  id: string;
  before: string;
  text: string;
  after: string;
  location: string;
  can_replace: boolean;
  reason: string | null;
};
type Results = {
  draft_revision?: number;
  matches: Match[];
  total: number;
  next_offset: number | null;
  replaceable_counts: Record<string, number>;
  version_number?: number;
  latest_version_id?: string;
  latest_version_number?: number;
};

class RequestError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function readResponse(response: Response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    throw new RequestError(
      typeof detail === "string" ? detail : detail?.message || "The request could not be completed. Please retry.",
      response.status,
    );
  }
  return data;
}

export function SearchReplaceDialog({
  api,
  versionId,
  sectionKey,
  sectionTitle,
  createdBy,
  historyHref,
  onClose,
  onSaved,
  draftId,
  draftRevision,
}: {
  api: string;
  versionId: string;
  sectionKey: string;
  sectionTitle: string;
  createdBy?: string;
  historyHref: string;
  onClose: () => void;
  onSaved: (message: string, versionId: string, draftRevision?: number) => void;
  draftId?: string;
  draftRevision?: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const revision = useRef(0);
  const searchAbort = useRef<AbortController | null>(null);
  const [scope, setScope] = useState<"document" | "section">("document");
  const [replaceTarget, setReplaceTarget] = useState<"all" | "occurrence">(
    "all",
  );
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [results, setResults] = useState<Results | null>(null);
  const [selected, setSelected] = useState<Match | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [searching, setSearching] = useState(false);
  const [replacingState, setReplacingState] = useState(false);
  const [completed, setCompleted] = useState(false);
  const busy = searching || replacingState;
  const [feedback, setFeedback] = useState<{ kind: "saved" | "error" | "info"; message: string } | null>(null);
  const [recovery, setRecovery] = useState<{ kind: "conflict" | "unknown" } | null>(null);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const replacing = useRef(false);
  const missingSection = scope === "section" && !sectionKey;
  const options = {
    query,
    scope,
    section_key: scope === "section" ? sectionKey : undefined,
    match_case: matchCase,
    whole_word: wholeWord,
  };
  const invalidReplacement =
    replacement.length > 2000 || /[<>\u0000-\u001f]/.test(replacement);
  const missingQuery = !query.trim();
  const missingReplacement = !replacement.trim();
  const single = replaceTarget === "occurrence";
  const editableCount = Object.values(results?.replaceable_counts || {}).reduce(
    (total, count) => total + count,
    0,
  );
  const bulkCount = Object.entries(results?.replaceable_counts || {}).reduce(
    (total, [text, count]) => total + (text === replacement ? 0 : count),
    0,
  );
  const replaceCount = single
    ? selected?.can_replace && selected.text !== replacement
      ? 1
      : 0
    : bulkCount;
  const selectedIndex =
    selected && results
      ? results.matches.findIndex((match) => match.id === selected.id) + 1
      : 0;
  const actionDisabled =
    busy || !!recovery || missingQuery || missingReplacement || invalidReplacement || missingSection || !results || replaceCount === 0;
  const area =
    scope === "section"
      ? `editable section ${sectionTitle}`
      : "the entire merged document";

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => {
      if (modal?.open) modal.close();
      searchAbort.current?.abort();
    };
  }, []);

  // Changing the query, scope, options or document invalidates every match ID.
  useEffect(() => {
    const token = ++revision.current;
    searchAbort.current?.abort();
    setResults(null);
    setSelected(null);
    setConfirming(false);
    if (replacingState || completed) return;
    if (!query.trim() || (scope === "section" && !sectionKey)) {
      setSearching(false);
      return;
    }
    const timer = setTimeout(() => {
      void search(0, token);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, scope, sectionKey, matchCase, wholeWord, versionId, draftId, draftRevision, refresh, replacingState, completed]);

  useEffect(() => {
    if (!replacing.current && !recovery) setFeedback(null);
  }, [query, scope, matchCase, wholeWord, replacement]);

  function closeDialog() {
    // Release the native top layer and restore its focus before the parent
    // starts the editor's input handoff or replaces the iframe.
    dialog.current?.close();
    onClose();
  }

  async function search(offset: number, token = revision.current) {
    if (!query.trim() || (scope === "section" && !sectionKey)) return;
    const controller = new AbortController();
    searchAbort.current?.abort();
    searchAbort.current = controller;
    setSearching(true);
    setNotice("");
    try {
      const data: Results = await fetch(
        draftId ? `${api}/editor-drafts/${draftId}/text-search` : `${api}/versions/${versionId}/text-search`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...options, offset, expected_revision: draftRevision }),
          signal: controller.signal,
        },
      ).then(readResponse);
      if (token !== revision.current) return;
      setResults((previous) => ({
        ...data,
        matches:
          offset && previous
            ? [...previous.matches, ...data.matches]
            : data.matches,
      }));
    } catch (error) {
      if (!controller.signal.aborted && token === revision.current)
        setNotice(
          error instanceof Error
            ? error.message
            : "Search could not be completed.",
        );
    } finally {
      if (token === revision.current && !controller.signal.aborted)
        setSearching(false);
    }
  }

  async function replaceSelected() {
    if (actionDisabled || replacing.current) return;
    replacing.current = true;
    ++revision.current;
    searchAbort.current?.abort();
    setSearching(false);
    setReplacingState(true);
    setFeedback({ kind: "info", message: `Replacing ${replaceCount} ${replaceCount === 1 ? "occurrence" : "occurrences"}${draftId ? " in your draft…" : " and saving a new version…"}` });
    try {
      const outcome = await fetch(
        `${api}/${draftId ? `editor-drafts/${draftId}` : `versions/${versionId}`}/${single ? "text-replace" : "text-replace-all"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...options,
            ...(single
              ? { match_id: selected!.id }
              : { expected_count: replaceCount }),
            replacement,
            expected_latest_version_id: results?.latest_version_id || versionId,
            expected_revision: results?.draft_revision ?? draftRevision,
            created_by: createdBy,
          }),
        },
      ).then(readResponse);
      if (typeof (draftId ? outcome?.draft_id : outcome?.saved_version_id) !== "string" || !Number.isInteger(outcome.replaced) || outcome.replaced < 1)
        throw new Error("The replacement could not be confirmed.");
      setSelected(null);
      setConfirming(false);
      setResults(null);
      const savedMessage = `${outcome.replaced} ${outcome.replaced === 1 ? "occurrence" : "occurrences"} replaced. ${draftId ? "Saved to your draft. No new version was created." : outcome.saved_version_number ? `Saved as version ${outcome.saved_version_number}.` : "The new version has been saved."}`;
      setRecovery(null);
      setFeedback({ kind: "saved", message: savedMessage });
      setCompleted(true);
      onSaved(savedMessage, draftId ? outcome.draft_id : outcome.saved_version_id, outcome.draft_revision);
    } catch (error) {
      setConfirming(false);
      setSelected(null);
      setResults(null);
      if (error instanceof RequestError && error.status === 409) {
        setRecovery({ kind: "conflict" });
        setFeedback({ kind: "error", message: "Replacement not saved. No text was changed. A newer version was saved while you were editing. Refresh matches for this document version and confirm again." });
      } else if (error instanceof RequestError && error.status < 500) {
        setFeedback({ kind: "error", message: `Replacement not saved. No text was changed. ${error.message}` });
      } else {
        setRecovery({ kind: "unknown" });
        setFeedback({ kind: "error", message: "The replacement could not be confirmed. Check version history before trying again." });
      }
    } finally {
      replacing.current = false;
      setReplacingState(false);
    }
  }

  function refreshMatches() {
    if (!recovery || replacing.current) return;
    if (recovery.kind === "conflict") {
      setRecovery(null);
      setFeedback({ kind: "info", message: "Refreshing matches for this document version. Review them and confirm the replacement again." });
      setRefresh(value => value + 1);
      return;
    }
  }

  return (
    <dialog
      ref={dialog}
      className="search-replace-dialog"
      aria-labelledby="search-replace-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!replacing.current) closeDialog();
      }}
    >
      <div className="search-replace-heading">
        <h2 id="search-replace-title">Search and replace</h2>
        <button
          type="button"
          className="secondary"
          disabled={replacingState}
          onClick={closeDialog}
          aria-label="Close search and replace"
        >
          Close
        </button>
      </div>
      {completed ? (
        <div className="search-replace-feedback saved" role="status" aria-label="Replacement status">
          <p>{feedback?.message}</p>
          <button type="button" onClick={closeDialog}>Done</button>
        </div>
      ) : <>
      <p className="muted search-replace-version">
        {results?.version_number ? `Searching version ${results.version_number}. ` : "Searching the document version open in the editor. "}
        {draftId ? "Replacements update the current draft. Use Save new version in the editor to publish them." : "Replacements use this version and save a new version."}
      </p>
      <fieldset disabled={replacingState}>
        <legend>Replace in</legend>
        <label>
          <input
            type="radio"
            name="search-scope"
            checked={scope === "document" && !single}
            onChange={() => {
              setScope("document");
              setReplaceTarget("all");
              setSelected(null);
              setConfirming(false);
            }}
          />
          Entire merged document
        </label>
        <label>
          <input
            type="radio"
            name="search-scope"
            checked={scope === "section" && !single}
            onChange={() => {
              setScope("section");
              setReplaceTarget("all");
              setSelected(null);
              setConfirming(false);
            }}
          />
          Editable section chosen in editor
          {sectionTitle
            ? ` — ${sectionTitle}`
            : " — no specific section selected"}
        </label>
        {(selected || single) && (
          <label>
            <input
              type="radio"
              name="search-scope"
              checked={single}
              onChange={() => {
                setReplaceTarget("occurrence");
                setConfirming(false);
              }}
            />
            Only the clicked occurrence{" "}
            {selected ? `(#${selectedIndex})` : "(choose a result below)"}
          </label>
        )}
        <div className="search-replace-inputs">
          <label>
            Find
            <input
              autoFocus
              aria-label="Find"
              value={query}
              maxLength={256}
              aria-invalid={missingQuery}
              aria-describedby="search-query-help"
              onChange={(event) => setQuery(event.target.value)}
            />
            {missingQuery && <small id="search-query-help">Enter text to find.</small>}
          </label>
          <label>
            Replace with
            <input
              aria-label="Replace with"
              value={replacement}
              maxLength={2000}
              aria-invalid={missingReplacement || invalidReplacement}
              aria-describedby="search-replacement-help"
              onChange={(event) => {
                setReplacement(event.target.value);
                setConfirming(false);
              }}
            />
            {missingReplacement && <small id="search-replacement-help">Enter replacement text.</small>}
            {!missingReplacement && invalidReplacement && <small id="search-replacement-help">Use replacement text without brackets, tabs or line breaks.</small>}
          </label>
        </div>
        <div className="search-replace-options">
          <label>
            <input
              type="checkbox"
              checked={matchCase}
              onChange={(event) => setMatchCase(event.target.checked)}
            />
            Match case
          </label>
          <label>
            <input
              type="checkbox"
              checked={wholeWord}
              onChange={(event) => setWholeWord(event.target.checked)}
            />
            Whole word
          </label>
        </div>
      </fieldset>
      {feedback && (
        <div className={`search-replace-feedback ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"} aria-label="Replacement status" aria-live="polite">
          <p>{feedback.message}</p>
          {recovery && recovery.kind !== "unknown" && <button type="button" className="secondary" disabled={busy} onClick={refreshMatches}>
            Refresh matches for this version
          </button>}
          {recovery?.kind === "unknown" && <a href={historyHref}>Check version history</a>}
        </div>
      )}
      <p role="status" aria-label="Search status" aria-live="polite">
        {missingSection
          ? "No specific section selected. Close this dialog and choose a section in the editor first."
          : notice ||
            (busy
              ? replacingState ? "Saving replacement…" : "Searching…"
              : results
                ? editableCount < results.total
                  ? `${editableCount} editable ${editableCount === 1 ? "occurrence" : "occurrences"} found; ${results.total - editableCount} read-only ${results.total - editableCount === 1 ? "match" : "matches"}.`
                  : `${results.total} ${results.total === 1 ? "occurrence" : "occurrences"} found.`
                : "Choose a scope and enter text to find.")}
      </p>
      <ol className="search-replace-results" aria-label="Search results">
        {results?.matches.map((match, index) => (
          <li key={match.id}>
            <button
              type="button"
              className={
                selected?.id === match.id
                  ? "search-match selected"
                  : "search-match"
              }
              aria-pressed={selected?.id === match.id}
              disabled={busy}
              onClick={() => {
                setSelected(match);
                setReplaceTarget("occurrence");
                setConfirming(false);
              }}
            >
              <small>
                {index + 1}. {match.location}
              </small>
              <span>
                {match.before}
                <mark>{match.text}</mark>
                {match.after}
              </span>
              {match.reason && <small>{match.reason}</small>}
            </button>
          </li>
        ))}
      </ol>
      {results?.next_offset != null && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void search(results.next_offset!)}
        >
          Load more occurrences
        </button>
      )}
      <div className="search-replace-confirmation">
        {single && selected ? (
          <>
            <p>
              Replace <strong>{selected.text}</strong> with{" "}
              {replacement ? (
                <strong>{replacement}</strong>
              ) : (
                <strong>empty text</strong>
              )}{" "}
              in occurrence{" "}
              {results!.matches.findIndex((match) => match.id === selected.id) +
                1}
              ?
            </p>
            <p className="muted">
              {draftId ? "This changes only the selected occurrence in your draft." : "This changes only the selected occurrence and saves a new document version."}
            </p>
            {invalidReplacement && (
              <p>Use replacement text without brackets, tabs or line breaks.</p>
            )}
            {selected.reason && <p>{selected.reason}</p>}
          </>
        ) : single ? (
          <p>Select an occurrence in the results above to replace it.</p>
        ) : results && !missingSection ? (
          <>
            <p>
              Replace{" "}
              <strong>
                {replaceCount}{" "}
                {replaceCount === 1 ? "occurrence" : "occurrences"}
              </strong>{" "}
              of <strong>{query}</strong> with{" "}
              <strong>{replacement || "empty text"}</strong> in {area}?
            </p>
            {results.total > editableCount && (
              <p className="muted">
                {results.total - editableCount} read-only{" "}
                {results.total - editableCount === 1
                  ? "match will"
                  : "matches will"}{" "}
                stay unchanged. Each read-only result shows why it cannot be
                replaced.
              </p>
            )}
            {editableCount > bulkCount && (
              <p className="muted">
                {editableCount - bulkCount}{" "}
                {editableCount - bulkCount === 1
                  ? "match already equals"
                  : "matches already equal"}{" "}
                the replacement text and will stay unchanged.
              </p>
            )}
            <p className="muted">
              Click a result to replace only that occurrence. {draftId ? "Confirming updates your draft without creating a version." : "Confirming saves one new document version."}
            </p>
          </>
        ) : (
          <p>
            Enter text to find. Click a result if you want to replace only one
            occurrence.
          </p>
        )}
        {invalidReplacement && !single && (
          <p>Use replacement text without brackets, tabs or line breaks.</p>
        )}
        {confirming ? (
          <div className="leave-dialog-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel replacement
            </button>
            <button
              type="button"
              disabled={actionDisabled}
              onClick={() => void replaceSelected()}
            >
              Confirm replacement
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={actionDisabled}
            onClick={() => setConfirming(true)}
          >
            {single
              ? "Replace clicked occurrence"
              : replaceCount
                ? `Replace all ${replaceCount} ${replaceCount === 1 ? "occurrence" : "occurrences"}`
                : "Replace all occurrences"}
          </button>
        )}
      </div>
      </>}
    </dialog>
  );
}

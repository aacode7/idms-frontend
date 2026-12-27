"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import { previewDocument, type FieldReport } from "../../lib/api/documents";
import type { ViewerConfig } from "../../lib/api/office";
import { editorConfig, lockRenewMs, lockSection, unlockOnExit, type EditorConfig } from "../../lib/api/sections";
import { OfficeFrame } from "../office/office-frame";

function Message({ text, error, onRetry }: { text: string; error?: boolean; onRetry?: () => void }) {
  return (
    <div className="office-viewer-message" role={error ? "alert" : "status"}>
      <p>{text}</p>
      {onRetry && (
        <button type="button" className="secondary" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

const fileKey = (viewer: ViewerConfig) => (viewer.config?.document as { key?: string } | undefined)?.key;

/** The final output with its cover sheet and filled values, read-only (FRS 3.7-3.9). */
export function WholeDocument({
  documentId,
  revisionId,
  changes,
  version,
  before,
  onOpened,
}: {
  documentId: string;
  revisionId: string;
  /** Marks what is new since the revision before. */
  changes: boolean;
  /** Another value asks for the text again. */
  version: string;
  /** Waits for edits that are still on their way from ONLYOFFICE. */
  before: () => Promise<void>;
  onOpened: (report: FieldReport) => void;
}) {
  const [viewer, setViewer] = useState<ViewerConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [wait, setWait] = useState<"saving" | "building" | "slow" | null>("building");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const calls = useRef({ before, onOpened });
  calls.current = { before, onOpened };

  useEffect(() => {
    let cancelled = false;
    setWait("saving");
    setError("");
    let timer = 0;
    // A very long document can outlast one request; the server keeps the finished file, so asking again picks it up.
    const open = (tries: number): Promise<void> =>
      previewDocument(documentId, revisionId, changes)
        .then((value) => {
          if (cancelled) return;
          window.clearTimeout(timer);
          setWait(null);
          // The same file stays open, so the reader keeps their place.
          setViewer((shown) => {
            if (shown && fileKey(shown) === fileKey(value)) return shown;
            setReady(false);
            return value;
          });
          calls.current.onOpened(value.report);
        })
        .catch((failure) => {
          if (cancelled) return;
          if (tries > 0 && failure instanceof ApiError && failure.status === 504) return open(tries - 1);
          setError(errorText(failure, "The document could not be opened."));
        });
    void calls.current.before().then(() => {
      if (cancelled) return;
      setWait("building");
      timer = window.setTimeout(() => setWait("slow"), 4000);
      return open(3);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [documentId, revisionId, changes, version, attempt]);

  if (error) return <Message error text={error} onRetry={() => setAttempt((count) => count + 1)} />;
  return (
    <>
      {!ready && (
        <Message
          text={
            wait === "saving"
              ? "Saving your changes…"
              : wait === "slow"
                ? "Putting the document together… A long document takes up to a minute the first time."
                : "Opening the document…"
          }
        />
      )}
      {ready && wait && (
        <p className="ws-updating" role="status">
          Bringing the text up to date…
        </p>
      )}
      {viewer && <OfficeFrame viewer={viewer} onReady={() => setReady(true)} onFailed={() => setError("ONLYOFFICE could not show the document.")} />}
    </>
  );
}

/** Why the section opened read-only, from the lock answer. */
function lockReason(failure: unknown) {
  if (failure instanceof ApiError && [403, 409, 422].includes(failure.status) && failure.message) return failure.message;
  return errorText(failure, "The section could not be locked for editing.");
}

/**
 * One section in ONLYOFFICE (FRS 3.7). While `edit` is on, this takes the lock, renews it every 10 minutes and
 * releases it on close. ONLYOFFICE saves to IDMS by itself; after a change the server releases the lock when the
 * text has arrived, so the lock tells when a closed section is saved.
 */
export function SectionFrame({
  sectionId,
  number,
  edit,
  before,
  onClosed,
  onOpened,
}: {
  sectionId: string;
  /** Its number in the whole document. ONLYOFFICE shows it, so a text open for reading is opened again when it changes. */
  number: string | null;
  edit: boolean;
  /** Waits for an earlier edit of a section to arrive, so the newest text opens. */
  before: () => Promise<void>;
  /** It was closed with changes that ONLYOFFICE still has to hand over. */
  onClosed: () => void;
  /** Whether it opened for editing, and why not. */
  onOpened: (editing: boolean, reason: string) => void;
}) {
  const [config, setConfig] = useState<EditorConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const calls = useRef({ before, onClosed, onOpened });
  calls.current = { before, onClosed, onOpened };
  const changed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let locked = false;
    changed.current = false;
    setConfig(null);
    setReady(false);
    setError("");
    const release = () => {
      if (locked && changed.current) calls.current.onClosed();
      else if (locked) void unlockOnExit(sectionId);
      locked = false;
    };
    (async () => {
      try {
        await calls.current.before();
        if (cancelled) return;
        let reason = "";
        if (edit) {
          try {
            await lockSection(sectionId);
            locked = true;
            if (cancelled) return release();
          } catch (failure) {
            reason = lockReason(failure);
          }
        }
        const value = await editorConfig(sectionId);
        if (cancelled) return;
        setConfig(value);
        calls.current.onOpened(value.editing, reason);
      } catch (failure) {
        if (!cancelled) setError(errorText(failure, "The section could not be opened."));
      }
    })();
    const renew = window.setInterval(() => {
      if (!locked) return;
      lockSection(sectionId).catch((failure) =>
        calls.current.onOpened(false, `${lockReason(failure)} What you typed until now is saved. Open the section again to go on.`),
      );
    }, lockRenewMs);
    window.addEventListener("pagehide", release);
    return () => {
      cancelled = true;
      window.clearInterval(renew);
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [sectionId, edit, edit ? null : number, attempt]);

  if (error) return <Message error text={error} onRetry={() => setAttempt((count) => count + 1)} />;
  return (
    <>
      {!ready && <Message text="Opening the section…" />}
      {config && (
        <OfficeFrame
          viewer={config}
          onReady={() => setReady(true)}
          onChanged={() => {
            if (!config.editing) return;
            changed.current = true;
          }}
          onFailed={() => setError("ONLYOFFICE could not open this section.")}
        />
      )}
    </>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";

export type DraftState = {
  draft_id: string;
  draft_revision: number;
  base_version_id: string;
  base_version_number: number;
  has_changes: boolean;
  updated_at?: string;
};

export async function draftRequest(url: string, body?: unknown) {
  const response = await fetch(url, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "The draft request could not be completed. Your editor remains open.");
  return data;
}

export function useEditorDraft(options: {
  api: string;
  session: () => string;
  snapshot: () => Promise<string | null>;
  backgroundSnapshot: () => boolean;
  prepareBackgroundSnapshot?: () => Promise<void>;
  metadata: () => { description: string; filename: string };
  canAutosave: () => boolean;
}) {
  const callbacks = useRef(options);
  callbacks.current = options;
  const current = useRef<DraftState | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const inputRevision = useRef(0);
  const documentRevision = useRef(0);
  const savedDocumentRevision = useRef(0);
  const syncing = useRef<Promise<DraftState | null> | null>(null);
  const [syncStatus, setSyncStatus] = useState("");
  const mounted = useRef(true);
  const failures = useRef(0);
  const nextAttempt = useRef(0);

  function configure(value: DraftState | null) {
    current.current = value;
    dirtyRef.current = false;
    inputRevision.current++;
    documentRevision.current = 0;
    savedDocumentRevision.current = 0;
    setDraft(value);
    setDirty(false);
    setSyncStatus(value ? "Draft saved" : "");
    failures.current = 0; nextAttempt.current = 0;
  }

  function changed(document = true) {
    if (!current.current) return;
    inputRevision.current++;
    if (document) documentRevision.current++;
    failures.current = 0; nextAttempt.current = 0;
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      setDirty(true);
      setSyncStatus("Unsaved draft changes");
    }
  }

  function update(value: DraftState) {
    current.current = value;
    if (mounted.current) setDraft(value);
  }

  async function synchronize(force = false): Promise<DraftState | null> {
    // Recheck after every waiter: several user operations may have arrived
    // during the same autosave. Only one may start the next checkpoint.
    while (syncing.current) await syncing.current;
    const start = current.current;
    if (!start || !dirtyRef.current) return start;
    const session = callbacks.current.session();
    const revision = inputRevision.current;
    const contentRevision = documentRevision.current;
    const operation = (async () => {
      if (mounted.current) setSyncStatus("Saving draft…");
      try {
        const contentChanged = contentRevision !== savedDocumentRevision.current;
        const background = !force && contentChanged && callbacks.current.backgroundSnapshot();
        // ONLYOFFICE's browser export displays a download modal. Background
        // saves use its server callback; explicit operations may export freshly.
        const snapshot = force && contentChanged ? await callbacks.current.snapshot() : null;
        if (background) await callbacks.current.prepareBackgroundSnapshot?.();
        const result: DraftState = await draftRequest(`${callbacks.current.api}/editor-sessions/${session}/${background ? "draft-autosave" : snapshot ? "draft-checkpoint" : "draft-metadata"}`, {
          snapshot_url: snapshot, expected_revision: start.draft_revision,
          ...callbacks.current.metadata(),
        });
        if (current.current?.draft_id !== start.draft_id || callbacks.current.session() !== session) return current.current;
        update(result);
        savedDocumentRevision.current = contentRevision;
        failures.current = 0; nextAttempt.current = 0;
        if (inputRevision.current === revision) {
          dirtyRef.current = false;
          if (mounted.current) setDirty(false);
        }
        if (mounted.current) setSyncStatus(dirtyRef.current ? "New draft changes pending" : "Draft saved");
        return result;
      } catch (error) {
        failures.current++;
        nextAttempt.current = Date.now() + Math.min(120000, 15000 * 2 ** Math.min(failures.current - 1, 3));
        if (mounted.current) setSyncStatus(error instanceof Error ? error.message : "Draft sync failed. Keep the editor open.");
        throw error;
      }
    })();
    syncing.current = operation;
    try { return await operation; }
    finally { if (syncing.current === operation) syncing.current = null; }
  }

  const synchronizeRef = useRef(synchronize);
  synchronizeRef.current = synchronize;
  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => {
      if (dirtyRef.current && !syncing.current && Date.now() >= nextAttempt.current && callbacks.current.canAutosave())
        void synchronizeRef.current().catch(() => {});
    }, 15000);
    return () => { mounted.current = false; clearInterval(timer); };
  }, []);

  return { draft, current, dirty, syncStatus, configure, changed, update, synchronize };
}

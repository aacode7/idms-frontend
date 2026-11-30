"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { SectionInsertion, type SectionInsertionRequest, type InsertionSection } from "../../../../../../../components/SectionInsertion";
import {
  FieldNavigator,
  type DocumentField,
} from "../../../../../../../components/FieldNavigator";

const api =
  process.env.NEXT_PUBLIC_IDMS_API_URL ?? "http://localhost:8000/api/v1";

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (
        id: string,
        config: object,
      ) => { destroyEditor?: () => void };
    };
  }
}

// ONLYOFFICE's API script is large and is shared by every editor view. Keep a
// single in-flight/completed load so navigating between anchors does not fetch
// or execute it again.
const editorApiLoads = new Map<string, Promise<void>>();

function loadEditorApi(documentServerUrl: string) {
  const scriptUrl = `${documentServerUrl.replace(/\/$/, "")}/web-apps/apps/api/documents/api.js`;
  const existing = editorApiLoads.get(scriptUrl);
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const current = document.querySelector<HTMLScriptElement>(
      `script[src="${scriptUrl}"]`,
    );
    if (current?.dataset.loaded === "true") {
      resolve();
      return;
    }
    const script = current ?? document.createElement("script");
    script.async = true;
    script.src = scriptUrl;
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = () => reject(new Error("ONLYOFFICE API failed to load"));
    if (!current) document.head.appendChild(script);
  });
  editorApiLoads.set(scriptUrl, promise);
  return promise;
}

function warmEditorConnection(documentServerUrl: string) {
  try {
    const url = new URL(documentServerUrl, window.location.href);
    if (
      document.head.querySelector(
        `link[rel="preconnect"][href="${url.origin}"]`,
      )
    )
      return;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = url.origin;
    document.head.appendChild(link);
  } catch {
    // The API request below will still provide the normal error message.
  }
}

type FieldPolicy = {
  count: number;
  skipped: { text: string; reason: string }[];
  items: DocumentField[];
};

const SKIP_REASONS: Record<string, string> = {
  in_heading: "in a heading (headings feed the table of contents)",
  in_field_result: "inside a field such as the table of contents",
  in_hyperlink: "inside a hyperlink",
  in_content_control: "inside an existing form field",
  in_tracked_change: "inside a tracked change",
  in_text_box: "inside a text box",
  unsupported_structure: "mixed with other content",
};

function FieldNotice({
  fields,
  readOnly,
  masterEditRegions,
}: {
  masterEditRegions: number;
  fields: FieldPolicy;
  readOnly: boolean;
}) {
  if (fields.count === 0 && !masterEditRegions)
    return (
      <p className="muted editor-fields">
        This document has no &lt; &gt; fields, so it opens read-only.
      </p>
    );
  return (
    <div className="muted editor-fields">
      <p>
        {readOnly
          ? "Remembered fields in this read-only view:"
          : masterEditRegions ? "Selected master sections and marked fields can be changed:" : "Only marked fields can be changed:"}{" "}
        {fields.count} field
        {fields.count === 1 ? "" : "s"}. Downloaded merged documents show the
        values without placeholder brackets.
      </p>
      {fields.skipped.length > 0 && (
        <details>
          <summary>
            {fields.skipped.length} field
            {fields.skipped.length === 1 ? "" : "s"} could not be made editable
          </summary>
          <ul>
            {fields.skipped.map((item, index) => (
              <li key={index}>
                &lt;{item.text}&gt;: {SKIP_REASONS[item.reason] ?? item.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function EditorPage() {
  const [masterEditRegions, setMasterEditRegions] = useState(0);
  const { documentId, versionId } = useParams<{
    documentId: string;
    versionId: string;
  }>();
  const query = useSearchParams();
  const holder = useRef<HTMLDivElement>(null);
  const tocBridge = useRef<Window | null>(null);
  const tocPending = useRef<{
    id: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const [tocReady, setTocReady] = useState(false);
  const [tocUpdating, setTocUpdating] = useState(false);
  const [fields, setFields] = useState<FieldPolicy | null>(null);
  // The server opens documents without <...> fields read-only, whatever the URL asked for.
  const [readOnly, setReadOnly] = useState(false);
  const [sectionInsertions, setSectionInsertions] = useState(false);
  const [inserting, setInserting] = useState(false);
  const insertionRef = useRef<SectionInsertionRequest | null>(null);
  const sessionRef = useRef("");
  const returnAfterSaveRef = useRef(false);
  const downloadAfterSaveRef = useRef(false);
  const completedRef = useRef(false);
  const editorChangedRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [initialMerge, setInitialMerge] = useState(false);
  const [defaultReturnTo, setDefaultReturnTo] = useState(
    `/documents/${documentId}/versions`,
  );
  // The last rejected-save message shown; the session stays open for a corrected save.
  const rejectionRef = useRef("");
  const [message, setMessage] = useState("Preparing document editor…");
  const [changeSummary, setChangeSummary] = useState(
    query.get("description") || "",
  );
  const [mergedDocumentName, setMergedDocumentName] = useState("");
  const [saving, setSaving] = useState(false);
  const [fieldEditing, setFieldEditing] = useState(false);
  const [savedVersionId, setSavedVersionId] = useState("");
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const mergeAnchors = (query.get("anchors") || query.get("anchor") || "")
    .split(",")
    .filter(Boolean);
  const activeAnchor = query.get("anchor") || mergeAnchors[0] || "";
  const activeAnchorIndex = Math.max(0, mergeAnchors.indexOf(activeAnchor));
  const mode = query.get("mode") === "view" ? "view" : "edit";
  const isInitialMerge = initialMerge;
  const mergeWorkspaceReturnTo = query.get("returnTo");
  const returnTo =
    (mergeWorkspaceReturnTo?.startsWith("/") &&
    !mergeWorkspaceReturnTo.startsWith("//")
      ? mergeWorkspaceReturnTo
      : null) || defaultReturnTo;

  useEffect(() => {
    let sessionId = "";
    let disposed = false;
    let editor: { destroyEditor?: () => void } | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    async function start() {
      setFields(null);
      setSectionInsertions(false);
      setReadOnly(false);
      setReady(false);
      completedRef.current = false;
      editorChangedRef.current = false;
      setSavedVersionId("");
      const response = await fetch(
        `${api}/versions/${versionId}/editor-session`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            description: query.get("description") || undefined,
            created_by: query.get("actor") || undefined,
          }),
        },
      );
      if (!response.ok) throw new Error(await response.text());
      const config = await response.json();
      if (disposed) return;
      const fieldsOnly = ["placeholders", "sections_and_placeholders"].includes(config.edit_policy);
      setMasterEditRegions(config.master_edit_regions ?? 0);
      setSectionInsertions(config.section_insertions === true);
      const opened = config.editorConfig?.mode === "view" ? "view" : mode;
      if (opened !== mode) setReadOnly(true);
      if (fieldsOnly)
        setFields({
          count: config.placeholder_fields ?? 0,
          skipped: config.placeholders_skipped ?? [],
          items: config.placeholder_items ?? [],
        });
      setMergedDocumentName(config.document?.title || "");
      setInitialMerge(
        query.get("initialMerge") === "1" && config.initial_merge === true,
      );
      if (config.return_to) setDefaultReturnTo(config.return_to);
      sessionId = config.session_id;
      sessionRef.current = sessionId;
      warmEditorConnection(config.documentServerUrl);
      loadEditorApi(config.documentServerUrl)
        .then(() => {
          if (!disposed && window.DocsAPI && holder.current) {
            const anchor = query.get("anchor");
            config.editorConfig = {
              ...config.editorConfig,
              ...(anchor
                ? {
                    actionLink: {
                      action: { type: "bookmark", data: anchor },
                    },
                  }
                : {}),
              customization: {
                ...config.editorConfig.customization,
                logo: {
                  ...config.editorConfig.customization?.logo,
                  visible: false,
                },
              },
            };
            editor = new window.DocsAPI.DocEditor("onlyoffice-editor", {
              ...config,
              events: {
                ...config.events,
                onDocumentStateChange: (event: { data?: boolean }) => {
                  editorChangedRef.current = event.data === true;
                },
                onDocumentReady: () => {
                  setReady(true);
                  setMessage(
                    opened === "view"
                      ? "Document ready. Read-only view; marked fields are remembered."
                      : fieldsOnly
                        ? config.master_edit_regions
                          ? "Document ready. Selected master sections and marked fields can be changed."
                          : "Document ready. Only marked fields can be changed."
                        : "Document ready. Use Update TOC to refresh entries and pagination before saving.",
                  );
                },
              },
              width: "100%",
              // The stable flex container accounts for the actual toolbar and
              // field-navigation heights, keeping focused forms on screen.
              height: "100%",
            });
            setMessage(
              anchor
                ? "Opening the merged section bookmark in the document editor. Use Save to create a new immutable version."
                : opened === "view"
                  ? "Read-only version view."
                  : "Use the editor Save button. IDMS will create the next immutable version automatically.",
            );
          }
        })
        .catch(() => {
          if (!disposed) setMessage("The document editor could not be loaded.");
        });
      if (opened === "edit")
        timer = setInterval(async () => {
          let state;
          try {
            const response = await fetch(
              `${api}/editor-sessions/${sessionId}`,
              { cache: "no-store" },
            );
            if (!response.ok) return;
            state = await response.json();
          } catch {
            return;
          }
          if (disposed) return;
          if (state.status === "saved") {
            setSavedVersionId(state.saved_version_id || "");
            setSaving(false);
            setMessage(
              "Saved as a new immutable version. Your edit note is now shown in version history.",
            );
            clearInterval(timer);
            finishSave(state.saved_version_id || versionId, config.return_to);
          }
          if (
            state.status === "active" &&
            state.conflict_message &&
            state.conflict_message !== rejectionRef.current
          ) {
            rejectionRef.current = state.conflict_message;
            returnAfterSaveRef.current = false;
            setSaving(false);
            cancelInsertion();
            setMessage(
              `${state.conflict_message} Correct the fields and save again.`,
            );
          }
          if (state.status === "conflict" || state.status === "rejected") {
            setSaving(false);
            cancelInsertion();
            setMessage(
              state.conflict_message ||
                "A newer version exists. Reload and compare before saving.",
            );
            clearInterval(timer);
          }
        }, 500);
    }
    start().catch((error) =>
      setMessage(
        error instanceof Error
          ? `Editor could not be started: ${error.message}`
          : "Editor could not be started. Please retry.",
      ),
    );
    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
      editor?.destroyEditor?.();
    };
  }, [mode, query, versionId]);

  async function downloadVersion(id: string) {
    try {
      const response = await fetch(
        `${api}/documents/${documentId}/versions/${id}/download-clean`,
        { cache: "no-store" },
      );
      if (!response.ok)
        throw new Error(
          "The saved document could not be downloaded. Please retry.",
        );
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download =
        response.headers
          .get("content-disposition")
          ?.match(/filename="([^"]+)"/)?.[1] || "document.docx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Download failed. Please retry.",
      );
    }
  }
  function finishSave(id: string, serverReturnTo?: string) {
    if (completedRef.current) return;
    completedRef.current = true;
    if (insertionRef.current) {
      void insertContent(id, insertionRef.current);
      return;
    }
    if (downloadAfterSaveRef.current) {
      downloadAfterSaveRef.current = false;
      downloadVersion(id);
    } else {
      const destination =
        mergeWorkspaceReturnTo?.startsWith("/") &&
        !mergeWorkspaceReturnTo.startsWith("//")
          ? mergeWorkspaceReturnTo
          : serverReturnTo || returnTo;
      window.location.assign(destination);
    }
  }
  function cancelInsertion() {
    insertionRef.current = null;
    setInserting(false);
  }
  async function insertContent(id: string, request: SectionInsertionRequest) {
    try {
      setMessage("Inserting content at the selected section position…");
      let target = request;
      if (id !== versionId) {
        // Field saves preserve block order, but change the text fingerprint of
        // a position containing a field. Resolve that same block in the save.
        const locations = await fetch(`${api}/versions/${id}/insertion-locations`, { cache: "no-store" });
        if (!locations.ok) throw new Error("Could not verify the insertion position after saving fields.");
        const data: { sections: InsertionSection[] } = await locations.json();
        const section = data.sections.find(item => item.key === request.section);
        const position = section?.positions.find(item => item.key.split("-")[0] === request.position.split("-")[0]);
        if (!section || !position) throw new Error("The selected position changed. Open the saved version and select a position again.");
        target = { ...request, section: section.key, position: position.key };
      }
      const response = await fetch(`${api}/versions/${id}/insert-content`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...target, description: changeSummary || undefined }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(typeof error?.detail === "string" ? error.detail : "Content could not be inserted. Check the content and retry.");
      }
      const outcome = await response.json();
      const destination = new URL(window.location.href);
      destination.pathname = `/documents/${documentId}/versions/${outcome.saved_version_id}/edit`;
      destination.searchParams.delete("initialMerge");
      window.location.assign(destination.toString());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Content could not be inserted. Please retry.");
      completedRef.current = false;
      cancelInsertion();
    }
  }
  function requestInsertion(request: SectionInsertionRequest) {
    if (!ready || saving || inserting || tocUpdating || fieldEditing) return;
    insertionRef.current = request;
    setInserting(true);
    if (readOnly || savedVersionId) {
      void insertContent(savedVersionId || versionId, request);
    } else {
      void saveDocument();
    }
  }
  async function saveDocument(action: "leave" | "download" = "leave") {
    if (!sessionRef.current || mode !== "edit" || readOnly || !ready || saving || fieldEditing)
      return;
    if (savedVersionId) {
      if (action === "download") downloadVersion(savedVersionId);
      else window.location.assign(returnTo);
      return;
    }
    downloadAfterSaveRef.current = action === "download";
    returnAfterSaveRef.current = action === "leave";
    setSaving(true);
    // A merge-workspace editor is a review step. Once its save has completed
    // (or the document is already current), return to that workspace instead
    // of leaving the user stranded in ONLYOFFICE.
    try {
      setMessage("Saving document… Waiting for editor changes to sync.");
      const syncDeadline = Date.now() + 15000;
      while (editorChangedRef.current) {
        if (Date.now() > syncDeadline)
          throw new Error(
            "The editor is still syncing your changes. Please retry Save after it reconnects.",
          );
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (isInitialMerge) {
        const detailsResponse = await fetch(
          `${api}/documents/${documentId}/versions/${versionId}/initial-merge-details`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              filename: mergedDocumentName || undefined,
              description: changeSummary || undefined,
            }),
          },
        );
        if (!detailsResponse.ok) throw new Error(await detailsResponse.text());
      }
      setMessage(
        returnAfterSaveRef.current
          ? "Saving document… You will return to the merge workspace automatically."
          : "Saving document…",
      );
      const response = await fetch(
        `${api}/editor-sessions/${sessionRef.current}/save`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ description: changeSummary || undefined }),
        },
      );
      if (!response.ok) throw new Error(await response.text());
      const outcome = (await response.json()) as {
        status?: string;
        message?: string;
        saved_version_id?: string;
      };
      if (outcome.status === "saved" && outcome.saved_version_id) {
        setSavedVersionId(outcome.saved_version_id);
        setSaving(false);
        finishSave(outcome.saved_version_id);
        return;
      }
      if (outcome.status === "rejected") {
        setSaving(false);
        cancelInsertion();
        returnAfterSaveRef.current = false;
        setMessage(
          `${outcome.message ?? "Save rejected."} Correct the fields and save again.`,
        );
        return;
      }
      // The server cleared the earlier rejection; a new one must be shown.
      rejectionRef.current = "";
      if (outcome.status === "unchanged") {
        setSaving(false);
        if (insertionRef.current) {
          finishSave(versionId);
          return;
        }
        if (downloadAfterSaveRef.current) {
          downloadAfterSaveRef.current = false;
          downloadVersion(versionId);
        } else {
          window.location.assign(returnTo);
        }
        return;
      }
      setMessage(
        "Saving in the document editor… IDMS will add the next version shortly.",
      );
    } catch (error) {
      setSaving(false);
      cancelInsertion();
      setMessage(
        error instanceof Error
          ? `IDMS could not start the save: ${error.message}`
          : "IDMS could not start the save. Your editor remains open; try again.",
      );
    }
  }
  function leaveAfterSaving() {
    setShowLeaveDialog(false);
    returnAfterSaveRef.current = true;
    void saveDocument();
  }
  function goToMergedSection(offset: number) {
    const nextAnchor = mergeAnchors[activeAnchorIndex + offset];
    if (!nextAnchor) return;
    const destination = new URL(window.location.href);
    destination.searchParams.set("anchor", nextAnchor);
    destination.searchParams.set("anchors", mergeAnchors.join(","));
    window.location.assign(destination.toString());
  }
  async function discardAndLeave() {
    if (leaving) return;
    setLeaving(true);
    setShowLeaveDialog(false);

    // The leave decision belongs to the user, not to the editor/network.  Send
    // small keepalive requests so they survive this navigation, then exit at
    // once. The discard endpoint makes late ONLYOFFICE callbacks harmless and
    // the initial-merge delete removes an unsaved generated v1.
    const cleanup: Promise<unknown>[] = [];
    if (sessionRef.current) {
      cleanup.push(
        fetch(`${api}/editor-sessions/${sessionRef.current}/discard`, {
          method: "POST",
          keepalive: true,
        }),
      );
    }
    if (isInitialMerge) {
      cleanup.push(
        fetch(
          `${api}/documents/${documentId}/versions/${versionId}/initial-merge`,
          {
            method: "DELETE",
            keepalive: true,
          },
        ),
      );
    }
    void Promise.allSettled(cleanup);
    window.location.assign(returnTo);
  }
  useEffect(() => {
    function receive(event: MessageEvent) {
      const data = event.data;
      if (
        event.origin !== window.location.origin ||
        !data ||
        data.sessionId !== sessionRef.current
      )
        return;
      if (data.type === "idms-toc-ready" && event.source) {
        tocBridge.current = event.source as Window;
        setTocReady(true);
      } else if (
        data.type === "idms-toc-result" &&
        event.source === tocBridge.current &&
        data.requestId === tocPending.current?.id
      ) {
        if (tocPending.current) clearTimeout(tocPending.current.timer);
        tocPending.current = null;
        setTocUpdating(false);
        setMessage(
          data.ok === true
            ? "Table of contents refreshed, including titles, numbering and page numbers. Save to keep this update."
            : "The editor could not confirm the TOC update. No successful refresh has been recorded.",
        );
      }
    }
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      if (tocPending.current) clearTimeout(tocPending.current.timer);
      tocPending.current = null;
      tocBridge.current = null;
    };
  }, []);
  function updateTableOfContents() {
    if (!tocBridge.current || tocPending.current) {
      setMessage(
        "The TOC update tool is not ready. Wait for the editor to load.",
      );
      return;
    }
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) =>
      value.toString(16).padStart(2, "0"),
    ).join("");
    const timer = setTimeout(() => {
      tocPending.current = null;
      setTocUpdating(false);
      setMessage(
        "TOC update timed out. Review the document and retry; refresh is not confirmed.",
      );
    }, 60000);
    tocPending.current = { id, timer };
    setTocUpdating(true);
    setMessage("Updating table of contents…");
    tocBridge.current.postMessage(
      { type: "idms-toc-update", sessionId: sessionRef.current, requestId: id },
      window.location.origin,
    );
  }

  return (
    <main className="editor-shell">
      <header className="editor-page-header">
        <div>
          <button
            className="back editor-back"
            type="button"
            onClick={() => setShowLeaveDialog(true)}
          >
            <span aria-hidden="true">←</span> Version history
          </button>
          <p className="eyebrow">
            {mode === "view" || readOnly ? "READ ONLY" : "EDITING WORKSPACE"}
          </p>
        </div>
        <div className="editor-controls">
          <p className="muted editor-status">{message}</p>
          {fields && (
            <FieldNotice
              fields={fields}
              masterEditRegions={masterEditRegions}
              readOnly={mode === "view" || readOnly}
            />
          )}
          {isInitialMerge && !savedVersionId && (
            <>
              <label className="editor-summary">
                Merged document name
                <input
                  value={mergedDocumentName}
                  onChange={(event) =>
                    setMergedDocumentName(event.target.value)
                  }
                  maxLength={255}
                  placeholder="Merged document.docx"
                />
              </label>
            </>
          )}
          {mode === "edit" && !readOnly && !savedVersionId && (
            <>
              {mergeAnchors.length > 1 && (
                <div
                  className="editor-change-navigation"
                  aria-label="Inserted section navigation"
                >
                  <span>
                    Inserted section {activeAnchorIndex + 1} of{" "}
                    {mergeAnchors.length}
                  </span>
                  <button
                    type="button"
                    className="editor-change-arrow"
                    disabled={activeAnchorIndex === 0 || fieldEditing}
                    onClick={() => goToMergedSection(-1)}
                    aria-label="Previous inserted section"
                    title="Previous inserted section"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="editor-change-arrow"
                    disabled={activeAnchorIndex === mergeAnchors.length - 1 || fieldEditing}
                    onClick={() => goToMergedSection(1)}
                    aria-label="Next inserted section"
                    title="Next inserted section"
                  >
                    ↓
                  </button>
                </div>
              )}
              <label className="editor-summary">
                Change summary
                <input
                  value={changeSummary}
                  onChange={(event) => setChangeSummary(event.target.value)}
                  maxLength={1000}
                  placeholder="e.g. Updated deployment requirements"
                />
              </label>
              <button
                type="button"
                className="editor-save"
                disabled={!ready || saving || tocUpdating || inserting || fieldEditing}
                title={fieldEditing ? "Apply or reload the field value before saving." : undefined}
                onClick={() => void saveDocument()}
              >
                {saving ? "Saving…" : "Save"}
              </button>
              {!fields && (
                <button
                  type="button"
                  className="secondary"
                  onClick={updateTableOfContents}
                  disabled={!tocReady || tocUpdating || saving || inserting}
                >
                  {tocUpdating ? "Updating TOC…" : "Update TOC"}
                </button>
              )}
              <button
                type="button"
                className="editor-download"
                disabled={!ready || saving || tocUpdating || inserting || fieldEditing}
                onClick={() => void saveDocument("download")}
              >
                Download clean DOCX
              </button>
            </>
          )}
          {mode === "view" && fields && fields.count > 0 && (
            <a
              className="button"
              href={`/documents/${documentId}/versions/${versionId}/edit?mode=edit&returnTo=${encodeURIComponent(returnTo)}`}
            >
              Edit fields
            </a>
          )}
          {savedVersionId && (
            <a
              className="button"
              href={`/documents/${documentId}/versions/${savedVersionId}/edit?mode=edit&returnTo=${encodeURIComponent(returnTo)}`}
            >
              Continue editing
            </a>
          )}
          {savedVersionId && (
            <a
              className="editor-download"
              href={`${api}/documents/${documentId}/versions/${savedVersionId}/download-clean`}
            >
              Download clean DOCX
            </a>
          )}
          {savedVersionId && (
            <a
              className="button editor-history"
              href={`/documents/${documentId}/versions`}
            >
              View version history →
            </a>
          )}
          {(mode === "view" || readOnly) && (
            <a
              className="editor-download"
              href={`/api/v1/documents/${documentId}/versions/${versionId}/download-clean`}
            >
              Download clean DOCX
            </a>
          )}
        </div>
      </header>
      {sectionInsertions && mode === "edit" && (
        <SectionInsertion
          api={api}
          versionId={versionId}
          disabled={!ready || saving || inserting || tocUpdating || fieldEditing}
          onInsert={requestInsertion}
        />
      )}
      {fields && (
        <FieldNavigator
          items={fields.items}
          sessionId={sessionRef.current}
          autoLocate={!activeAnchor}
          editable={mode === "edit" && !readOnly && !saving && !savedVersionId}
          onEditingChange={setFieldEditing}
        />
      )}
      <div className="editor-frame">
        <div ref={holder} id="onlyoffice-editor" style={{ height: "100%" }} />
      </div>
      {showLeaveDialog && (
        <div className="leave-dialog-backdrop" role="presentation">
          <section
            className="leave-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-editor-title"
          >
            <h2 id="leave-editor-title">Save changes before leaving?</h2>
            <p>
              {isInitialMerge
                ? "Don’t save will permanently delete this newly generated version 1 document."
                : "Don’t save discards only the edits made in this editor session. Existing versions stay unchanged."}
            </p>
            {fieldEditing && <p>Cancel this dialog and apply or reload the field value before saving.</p>}
            <div className="leave-dialog-actions">
              <button
                type="button"
                className="secondary"
                disabled={leaving}
                onClick={() => setShowLeaveDialog(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="delete-document"
                disabled={leaving}
                onClick={discardAndLeave}
              >
                {leaving ? "Discarding…" : "Don’t save"}
              </button>
              <button
                type="button"
                disabled={saving || leaving || fieldEditing}
                onClick={leaveAfterSaving}
              >
                {saving ? "Saving…" : "Save and leave"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

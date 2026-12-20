"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import {
  SectionInsertion,
  type SectionInsertionRequest,
  type InsertionSection,
} from "../../../../../../../components/SectionInsertion";
import {
  FieldNavigator,
  type DocumentField,
} from "../../../../../../../components/FieldNavigator";
import { SectionHeadingEditor, type SectionHeadingReview } from "../../../../../../../components/SectionHeadingEditor";
import { SearchReplaceDialog } from "../../../../../../../components/SearchReplaceDialog";
import {
  CommentsSide,
  CommentsToggle,
  useDocumentReview,
} from "../../../../../../../components/comments/document-side";
import { draftRequest, useEditorDraft } from "../../../../../../../components/editor/useEditorDraft";
import { loadEditorApi, preloadEditorApi, refreshPinnedNavigation, requestEditorTools } from "../../../../../../../components/editor/loading";

const api =
  process.env.NEXT_PUBLIC_IDMS_API_URL ?? "http://localhost:8000/api/v1";

type EditableSection = {
  key: string;
  title: string;
  level: number;
  block_index: number;
};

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

type FieldPolicy = {
  count: number;
  skipped: { text: string; reason: string }[];
  items: DocumentField[];
};

class DraftReviewCancelledError extends Error {
  constructor() {
    super("Draft synchronization cancelled. Your edits remain in the editor.");
  }
}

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
          : masterEditRegions
            ? "The selected section and marked fields can be changed:"
            : "Only marked fields can be changed:"}{" "}
        {fields.count} field
        {fields.count === 1 ? "" : "s"}.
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
  const [editableSections, setEditableSections] = useState<EditableSection[]>(
    [],
  );
  const [selectedSection, setSelectedSection] = useState("");
  const sectionSwitchRef = useRef<{
    section: EditableSection;
    occurrence: number;
    matchCount: number;
  } | null>(null);
  const { documentId, versionId: routeVersionId } = useParams<{
    documentId: string;
    versionId: string;
  }>();
  const query = useSearchParams();
  const resumeSessionRef = useRef<string | undefined>(query.get("resumeSession") || undefined);
  // A resumed cache can already contain edits before the plugin takes its
  // initial snapshot. Validate that draft before searching a stored version.
  const resumedDraftNeedsSaveRef = useRef(Boolean(query.get("resumeSession")));
  const [versionId, setVersionId] = useState(routeVersionId);
  const [sectionKey, setSectionKey] = useState(query.get("editSection") || "");
  const sectionCache = useRef(new Map<string, EditableSection[]>());
  const draftIdRef = useRef<string | undefined>(query.get("draft") || undefined);
  const [draftEpoch, setDraftEpoch] = useState(0);
  const draftOperationRef = useRef(false);
  const [draftTransitionError, setDraftTransitionError] = useState("");
  const draftTransitionRef = useRef<{ version: string; draft?: string; section: string } | null>(null);
  const sectionIdentityRef = useRef<{title: string; level: number; occurrence: number} | undefined>(undefined);
  const [showDraftDownload, setShowDraftDownload] = useState(false);
  const [draftDownloadError, setDraftDownloadError] = useState("");
  const [pendingPublishedDownload, setPendingPublishedDownload] = useState<{id: string; number: number} | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [editorFocusAllowed, setEditorFocusAllowed] = useState(false);
  const editorFocusBridge = useRef<Window | null>(null);
  const [inputRestoring, setInputRestoring] = useState(false);
  const [inputRestoreError, setInputRestoreError] = useState("");
  const inputRestoreRef = useRef<{id: string; timer: ReturnType<typeof setTimeout>} | null>(null);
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
  const [wholeDocumentView, setWholeDocumentView] = useState(false);
  const [sectionInsertions, setSectionInsertions] = useState(false);
  const [inserting, setInserting] = useState(false);
  const insertionRef = useRef<SectionInsertionRequest | null>(null);
  const sessionRef = useRef("");
  const returnAfterSaveRef = useRef(false);
  const downloadAfterSaveRef = useRef(false);
  const completedRef = useRef(false);
  const saveConfirmationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorChangedRef = useRef(false);
  const editorEverChangedRef = useRef(false);
  const editorRevisionRef = useRef(0);
  const changeCheckCapableRef = useRef(false);
  const captionMarkersRef = useRef(false);
  const changeCheckRef = useRef<{
    id: string;
    resolve: (changed: boolean | undefined) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const checkingSearchRef = useRef(false);
  const editorReadinessRef = useRef({ versionId, document: false, tools: false, sectionRequired: false });
  const searchReadyRef = useRef<{
    versionId: string;
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const initialDetailsRef = useRef({ filename: "", description: "" });
  const [ready, setReady] = useState(false);
  const [ribbonReady, setRibbonReady] = useState(false);
  const [editorSlow, setEditorSlow] = useState(false);
  const [editorLoadError, setEditorLoadError] = useState("");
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
  const savingRef = useRef(false);
  savingRef.current = saving;
  const pollSessionNowRef = useRef<() => void>(() => {});
  const [fieldValueEditing, setFieldEditing] = useState(false);
  const [headingEditing, setHeadingEditing] = useState(false);
  const [canSearchReplace, setCanSearchReplace] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchOpening, setSearchOpening] = useState(false);
  const searchOpeningRef = useRef(false);
  const searchPreparationRef = useRef(false);
  const [searchSaveError, setSearchSaveError] = useState("");
  const [searchReplacementVersion, setSearchReplacementVersion] = useState("");
  const [replacementReopenError, setReplacementReopenError] = useState("");
  const exportPendingRef = useRef<{
    id: string;
    timer: ReturnType<typeof setTimeout>;
    resolve: (url: string) => void;
    reject: (error: Error) => void;
    markersOnly?: boolean;
  } | null>(null);
  const fieldEditing = inputRestoring || Boolean(inputRestoreError) || fieldValueEditing || headingEditing || searchOpen || searchOpening || Boolean(searchReplacementVersion) || Boolean(draftTransitionError);
  const headingReviewRef = useRef<SectionHeadingReview>(null);
  const fieldBridge = useRef<Window | null>(null);
  const nativeSaveRef = useRef<() => void>(() => {});
  nativeSaveRef.current = () => {
    if (draft.current.current) void saveDraftCheckpoint();
    else void saveDocument();
  };
  const finishSaveRef = useRef<(id: string, returnTo?: string) => void>(() => {});
  finishSaveRef.current = finishSave;
  const reviewingSaveRef = useRef(false);
  const saveTransportRef = useRef(false);
  const [savedVersionId, setSavedVersionId] = useState("");
  const [failedSectionSwitch, setFailedSectionSwitch] = useState<{
    section: EditableSection;
    occurrence: number;
    matchCount: number;
  } | null>(null);
  const [showDiscardSectionDialog, setShowDiscardSectionDialog] = useState(false);
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [recoverableDrafts, setRecoverableDrafts] = useState<{draft_id: string; base_version_id: string; base_version_number: number}[]>([]);
  const draft = useEditorDraft({
    api, session: () => sessionRef.current, snapshot: () => readOnly ? Promise.resolve(null) : exportDraftSnapshot(),
    backgroundSnapshot: () => !readOnly,
    prepareBackgroundSnapshot: async () => {
      if (captionMarkersRef.current) await exportDraftSnapshot(true);
    },
    metadata: () => ({description: changeSummary, filename: mergedDocumentName}),
    canAutosave: () => ready && ribbonReady && !saving && !draftOperationRef.current && !editorChangedRef.current && !fieldEditing && !inserting && !tocUpdating,
  });
  const mergeAnchors = (query.get("anchors") || query.get("anchor") || "")
    .split(",")
    .filter(Boolean);
  const activeAnchor = query.get("anchor") || mergeAnchors[0] || "";
  const activeAnchorIndex = Math.max(0, mergeAnchors.indexOf(activeAnchor));
  const mode = query.get("mode") === "view" ? "view" : "edit";
  // Comments beside the editor: the Editor addresses review comments while editing.
  const review = useDocumentReview(documentId);
  const [sideOpen, setSideOpen] = useState(false);
  const [unresolved, setUnresolved] = useState<number | null>(null);
  const isInitialMerge = initialMerge;
  const mergeWorkspaceReturnTo = query.get("returnTo");
  const returnTo =
    (mergeWorkspaceReturnTo?.startsWith("/") &&
    !mergeWorkspaceReturnTo.startsWith("//")
      ? mergeWorkspaceReturnTo
      : null) || defaultReturnTo;

  useEffect(() => {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 5000);
    // Resource hint only: the authenticated session configuration remains the
    // authority for which script is executed and when an editor is created.
    void fetch(`${api}/integrations/onlyoffice/startup`, {signal: controller.signal})
      .then(response => response.ok ? response.json() : null)
      .then(config => { if (typeof config?.documentServerUrl === "string") preloadEditorApi(config.documentServerUrl); })
      .catch(() => {}).finally(() => clearTimeout(deadline));
    return () => { clearTimeout(deadline); controller.abort(); };
  }, []);

  useEffect(() => {
    if (!ready || ribbonReady) return;
    // Reconnect automatically without reloading or bypassing native readiness.
    const ping = () => requestEditorTools(holder.current, sessionRef.current);
    ping();
    const timer = setInterval(ping, 2000);
    return () => clearInterval(timer);
  }, [ready, ribbonReady]);

  // The cover blocks pointer access while the plugin prepares native focus.
  // Operation flags must not leave the iframe inert during that handoff: section
  // switches await tools readiness before clearing those same flags.
  const focusPreparing = editorFocusAllowed && !searchOpen;
  const editorCovered = !ready || !ribbonReady || saving || searchOpening ||
    Boolean(searchReplacementVersion) || Boolean(draftTransitionError) || inputRestoring || Boolean(inputRestoreError);
  // A transition timeout keeps the cover, but must still allow the current
  // plugin's focus handshake to complete and recover without losing its session.
  const editorInert = !ready || Boolean(editorLoadError) ||
    Boolean(inputRestoreError) || searchOpen || (!focusPreparing && editorCovered);

  useEffect(() => {
    if (!ready || !ribbonReady) return;
    const currentVersion = editorReadinessRef.current.versionId;
    if (draftTransitionError && draftTransitionRef.current?.version === currentVersion) {
      draftTransitionRef.current = null;
      setDraftTransitionError("");
      prepareTransitionInput();
    }
    if (replacementReopenError && searchReplacementVersion === currentVersion) {
      draftTransitionRef.current = null;
      setReplacementReopenError("");
      setSearchReplacementVersion("");
      prepareTransitionInput();
    }
  }, [draftTransitionError, replacementReopenError, searchReplacementVersion, ready, ribbonReady]);

  useEffect(() => {
    if (!ready || !editorFocusAllowed || !editorFocusBridge.current || editorInert) return;
    const target = editorFocusBridge.current, sessionId = sessionRef.current;
    let frame: number | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    function schedule() {
      if (stopped) return;
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (retry !== undefined) clearTimeout(retry);
      frame = requestAnimationFrame(focus);
    }
    function focus() {
      if (stopped || sessionRef.current !== sessionId) return;
      // Native startup/modal cleanup can undo the first focus attempt. Keep
      // the same handoff alive until it is acknowledged, and retry immediately
      // when the browser returns to this document. No editor is recreated.
      retry = setTimeout(schedule, 250);
      if (document.hidden) return;
      // Check the committed DOM, not just a readiness flag. An inert iframe
      // cannot focus its native input even when its document has rendered.
      if (!holder.current || holder.current.inert || document.querySelector("dialog[open]")) return;
      // A cached active input inside an iframe does not establish the outer
      // document's focus chain after a native select or modal took focus.
      const editorFrame = holder.current.querySelector("iframe");
      editorFrame?.focus({preventScroll: true});
      editorFrame?.contentWindow?.focus();
      target.postMessage({type: "idms-editor-focus-allowed", sessionId,
        anchor: query.get("anchor") || ""}, window.location.origin);
    }
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      stopped = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (retry !== undefined) clearTimeout(retry);
      window.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [ready, editorFocusAllowed, editorInert, query]);

  useEffect(() => {
    if (!inputRestoreError) return;
    let wasBackground = document.hidden || !document.hasFocus();
    function background() {
      if (document.hidden || !document.hasFocus()) wasBackground = true;
    }
    function recover() {
      if (document.hidden || !document.hasFocus()) { wasBackground = true; return; }
      // Focusing/covering an iframe also emits focus events. Only an actual
      // return from a background document may retry an expired handoff.
      if (!wasBackground) return;
      wasBackground = false;
      setEditorFocusAllowed(false);
      setInputRestoreError("");
      setInputRestoring(true);
    }
    window.addEventListener("blur", background);
    window.addEventListener("focus", recover);
    document.addEventListener("visibilitychange", recover);
    return () => {
      window.removeEventListener("blur", background);
      window.removeEventListener("focus", recover);
      document.removeEventListener("visibilitychange", recover);
    };
  }, [inputRestoreError]);

  useEffect(() => {
    if (!editorCovered && editorFocusAllowed) setEditorFocusAllowed(false);
  }, [editorCovered, editorFocusAllowed]);

  useEffect(() => {
    if (!inputRestoring || searchOpen || saving || searchOpening || searchReplacementVersion || !ready || !ribbonReady || inputRestoreRef.current) return;
    const target = fieldBridge.current;
    if (!target) return;
    const id = `input-${Date.now()}-${Math.random()}`;
    const timer = setTimeout(() => {
      if (inputRestoreRef.current?.id !== id) return;
      inputRestoreRef.current = null;
      setInputRestoring(false);
      setInputRestoreError("The editor could not restore keyboard focus. Your open edits are preserved.");
    }, 60000);
    inputRestoreRef.current = {id, timer};
    target.postMessage({type: "idms-editor-input-resume", sessionId: sessionRef.current,
      requestId: id}, window.location.origin);
  }, [inputRestoring, searchOpen, saving, searchOpening, searchReplacementVersion, ready, ribbonReady]);

  useEffect(() => () => { if (inputRestoreRef.current) clearTimeout(inputRestoreRef.current.timer); }, []);

  useEffect(() => {
    let sessionId = "";
    let disposed = false;
    let editor: { destroyEditor?: () => void } | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pollRunning = false;
    let pollingStopped = false;
    let pollFailures = 0;
    const pollController = new AbortController();
    const onVisible = () => {
      if (document.visibilityState === "visible") pollSessionNowRef.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    async function start() {
      setSectionInsertions(false);
      setCanSearchReplace(false);
      setReadOnly(false);
      setWholeDocumentView(false);
      setReady(false);
      setRibbonReady(false);
      setEditorFocusAllowed(false);
      if (inputRestoreRef.current) clearTimeout(inputRestoreRef.current.timer);
      inputRestoreRef.current = null;
      setInputRestoring(false);
      setInputRestoreError("");
      editorFocusBridge.current = null;
      setEditorSlow(false);
      setEditorLoadError("");
      sessionRef.current = "";
      loadTimer = setTimeout(() => {
        if (!disposed) setEditorSlow(true);
      }, 60000);
      completedRef.current = false;
      editorChangedRef.current = false;
      editorEverChangedRef.current = false;
      editorRevisionRef.current = 0;
      changeCheckCapableRef.current = false;
      captionMarkersRef.current = false;
      editorReadinessRef.current = { versionId, document: false, tools: false, sectionRequired: false };
      setSavedVersionId("");
      // The server validates the requested section and returns its authoritative
      // inventory. Avoid a separate document preparation before this request.
      const requestedSection = mode === "edit" ? sectionKey || undefined : undefined;
      const response = await fetch(
        `${api}/versions/${versionId}/editor-session`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            editable_section_key: requestedSection,
            editable_section_identity: sectionIdentityRef.current,
            description: query.get("description") || undefined,
            created_by: query.get("actor") || undefined,
            resume_session_id: resumeSessionRef.current,
            draft_mode: true,
            draft_id: draftIdRef.current,
            expected_draft_revision: draftIdRef.current ? draft.current.current?.draft_revision : undefined,
            recover_checkpoint_only: query.get("checkpointOnly") === "1",
          }),
        },
      );
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(typeof error?.detail === "string" ? error.detail : "The document editor could not be started.");
      }
      const config = await response.json();
      if (disposed) return;
      sectionIdentityRef.current = undefined;
      let sections = config.editable_sections;
      // Older APIs do not include inventory. Retain compatibility without
      // changing the new server's single-request startup.
      if (mode === "edit" && sections === undefined) {
        sections = draftIdRef.current ? undefined : sectionCache.current.get(versionId);
        if (!sections) {
          const outline = await fetch(draftIdRef.current
            ? `${api}/editor-drafts/${draftIdRef.current}/editable-sections`
            : `${api}/versions/${versionId}/editable-sections`, {cache: "no-store"});
          if (outline.ok) sections = await outline.json();
          else if (outline.status !== 422 && outline.status !== 404) throw new Error("Could not load document sections.");
        }
      }
      if (disposed) return;
      const selectedKey = config.editable_section_key ?? requestedSection ?? (Array.isArray(sections) ? "__none__" : undefined);
      setEditableSections(Array.isArray(sections) ? sections : []);
      setSelectedSection(selectedKey && selectedKey !== "__none__" ? selectedKey : "");
      draft.configure(config.draft_id ? config : null);
      if (config.draft_id) {
        draftIdRef.current = config.draft_id;
        if (Array.isArray(config.editable_sections)) setEditableSections(config.editable_sections);
        setChangeSummary(config.draft_description || "");
        const address = new URL(window.location.href);
        address.searchParams.set("draft", config.draft_id);
        if (selectedKey && selectedKey !== "__none__") address.searchParams.set("editSection", selectedKey);
        else address.searchParams.delete("editSection");
        address.searchParams.delete("checkpointOnly");
        window.history.replaceState(window.history.state, "", address.toString());
      }
      resumeSessionRef.current = undefined;
      setWholeDocumentView(config.whole_document_view === true);
      setCanSearchReplace(config.text_search_replace === true);
      const fieldsOnly = ["placeholders", "sections_and_placeholders"].includes(
        config.edit_policy,
      );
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
      else setFields(null);
      setMergedDocumentName(config.document?.title || "");
      initialDetailsRef.current = { filename: config.document?.title || "", description: query.get("description") || "" };
      setInitialMerge(
        query.get("initialMerge") === "1" && config.initial_merge === true,
      );
      if (config.return_to) setDefaultReturnTo(config.return_to);
      sessionId = config.session_id;
      sessionRef.current = sessionId;
      // Generated editing sessions restrict their ribbon in the field plugin.
      // Keep the loading cover until that plugin has installed its rule.
      const waitsForRibbon = fieldsOnly && opened === "edit" &&
        Boolean(config.editorConfig?.plugins?.autostart?.length);
      editorReadinessRef.current.sectionRequired = waitsForRibbon && config.master_edit_regions > 0 &&
        Boolean(selectedKey && selectedKey !== "__none__");
      if (!waitsForRibbon) {
        setRibbonReady(true);
        editorReadinessRef.current.tools = true;
      }
      Promise.all([loadEditorApi(config.documentServerUrl), refreshPinnedNavigation(config.documentServerUrl)])
        .then(() => {
          if (!disposed && window.DocsAPI && holder.current) {
            const mount = document.createElement("div");
            mount.id = "onlyoffice-editor";
            mount.style.height = "100%";
            holder.current.replaceChildren(mount);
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
                  if (disposed || sessionRef.current !== sessionId) return;
                  editorChangedRef.current = event.data === true;
                  if (event.data === true) {
                    draft.changed();
                    editorEverChangedRef.current = true;
                    editorRevisionRef.current++;
                  }
                },
                onDocumentReady: () => {
                  if (disposed || sessionRef.current !== sessionId) return;
                  if (loadTimer) clearTimeout(loadTimer);
                  setEditorSlow(false);
                  setReady(true);
                  editorReadinessRef.current.document = true;
                  resolveSearchReadiness();
                  setMessage(
                    opened === "view"
                      ? config.whole_document_view ? "Document ready. View only." : "Document ready. Read-only view; marked fields are remembered."
                      : fieldsOnly
                        ? !editorReadinessRef.current.tools
                          ? config.master_edit_regions ? "Preparing the selected section for editing…" : "Preparing marked fields for editing…"
                          : config.master_edit_regions
                            ? "Document ready. The selected section and marked fields can be changed."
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
                ? config.draft_id
                  ? "Opening the merged section bookmark. Autosave preserves your draft; use Save new version to publish."
                  : "Opening the merged section bookmark in the document editor. Use Save to create a new immutable version."
                : opened === "view"
                  ? "Read-only version view."
                  : config.draft_id
                    ? "Autosave preserves your draft. Use Save new version to publish."
                    : "Use the editor Save button. IDMS will create the next immutable version automatically.",
            );
          }
        })
        .catch(() => {
          if (!disposed) {
            setEditorLoadError("The document editor could not be loaded.");
            setMessage("The document editor could not be loaded.");
          }
        });
      if (opened === "edit") {
        const poll = async () => {
          if (disposed || pollingStopped || pollRunning) return;
          pollRunning = true;
          let processingSave = false;
          try {
            let state;
            try {
              const response = await fetch(
                `${api}/editor-sessions/${sessionId}`,
                { cache: "no-store", signal: AbortSignal.any([pollController.signal, AbortSignal.timeout(15000)]) },
              );
              if (!response.ok) throw new Error("Session status unavailable");
              state = await response.json();
              pollFailures = 0;
            } catch {
              pollFailures++;
              return;
            }
            if (disposed) return;
            if (config.draft_id) {
              if (["saved", "discarded"].includes(state.session_status)) pollingStopped = true;
              return;
            }
            processingSave = state.status === "saving";
            if (state.status === "saved" || state.status === "unchanged") {
              if (saveConfirmationTimer.current) clearTimeout(saveConfirmationTimer.current);
              setSavedVersionId(state.saved_version_id || "");
              setSaving(false);
              setMessage(state.status === "unchanged"
                ? "No document changes were found."
                : "Saved as a new immutable version. Your edit note is now shown in version history.");
              pollingStopped = true;
              finishSaveRef.current(state.saved_version_id || versionId, config.return_to);
            }
            if (
              state.status === "active" &&
              state.conflict_message &&
              !saveTransportRef.current &&
              state.conflict_message !== rejectionRef.current
            ) {
              if (saveConfirmationTimer.current) clearTimeout(saveConfirmationTimer.current);
              rejectionRef.current = state.conflict_message;
              if (sectionSwitchRef.current) setFailedSectionSwitch(sectionSwitchRef.current);
              sectionSwitchRef.current = null;
              returnAfterSaveRef.current = false;
              setSaving(false);
              if (searchPreparationRef.current) setSearchSaveError(state.conflict_message);
              cancelInsertion();
              setMessage(
                `${state.conflict_message} Correct the fields and save again.`,
              );
            }
            if (state.status === "conflict" || state.status === "rejected") {
              if (saveConfirmationTimer.current) clearTimeout(saveConfirmationTimer.current);
              if (sectionSwitchRef.current) setFailedSectionSwitch(sectionSwitchRef.current);
              sectionSwitchRef.current = null;
              setSaving(false);
              if (searchPreparationRef.current)
                setSearchSaveError(state.conflict_message || "The save could not be completed.");
              cancelInsertion();
              setMessage(
                state.conflict_message ||
                  "A newer version exists. Reload and compare before saving.",
              );
              pollingStopped = true;
            }
          } finally {
            pollRunning = false;
            if (!disposed && !pollingStopped) {
              const delay = pollFailures
                ? Math.min(30000, 1000 * 2 ** Math.min(pollFailures, 5))
                : savingRef.current || processingSave
                  ? 500
                  : document.visibilityState === "hidden" ? 30000 : 5000;
              timer = setTimeout(() => void poll(), delay);
            }
          }
        };
        pollSessionNowRef.current = () => {
          if (timer) clearTimeout(timer);
          void poll();
        };
        pollSessionNowRef.current();
      }
    }
    start().catch((error) => {
      const message = error instanceof Error ? error.message : "Editor could not be started. Please retry.";
      setMessage(`Editor could not be started: ${message}`);
      setEditorLoadError(message);
    });
    return () => {
      disposed = true;
      pollingStopped = true;
      pollController.abort();
      pollSessionNowRef.current = () => {};
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearTimeout(timer);
      if (loadTimer) clearTimeout(loadTimer);
      if (saveConfirmationTimer.current) clearTimeout(saveConfirmationTimer.current);
      editor?.destroyEditor?.();
    };
  }, [mode, versionId, sectionKey, draftEpoch]);

  useEffect(() => {
    if (mode !== "edit" || query.get("draft") || query.get("resumeSession")) return;
    let disposed = false;
    draftRequest(`${api}/documents/${documentId}/editor-drafts`)
      .then(rows => { if (!disposed && Array.isArray(rows)) setRecoverableDrafts(rows); })
      .catch(() => {});
    return () => { disposed = true; };
  }, [documentId, mode]);

  function exportDraftSnapshot(markersOnly = false): Promise<string> {
    if (!fieldBridge.current) return Promise.reject(new Error("The editor snapshot tools are not ready. Keep the editor open."));
    return new Promise((resolve, reject) => {
      const id = `draft-${Date.now()}-${Math.random()}`;
      const timer = setTimeout(() => {
        exportPendingRef.current = null;
        reject(new Error("The editor snapshot was not ready in time. Your draft remains open."));
      }, 90000);
      exportPendingRef.current = {id, timer, resolve, reject, markersOnly};
      fieldBridge.current!.postMessage({type: markersOnly ? "idms-editor-caption-markers" : "idms-editor-export-request",
        sessionId: sessionRef.current, requestId: id}, window.location.origin);
    });
  }

  async function reviewAndSyncDraft(action: "save" | "search" = "save") {
    if (readOnly) return draft.synchronize(true);
    const needsReview = masterEditRegions > 0 && Boolean(selectedSection);
    const confirmed = await (headingReviewRef.current?.review(action) ?? Promise.resolve(!needsReview));
    if (!confirmed) throw new DraftReviewCancelledError();
    const deadline = Date.now() + 15000;
    while (editorChangedRef.current) {
      if (Date.now() > deadline) throw new Error("The editor is still syncing. Keep it open and retry.");
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return draft.synchronize(true);
  }

  function prepareTransitionInput() {
    if (!editorFocusBridge.current) return;
    // A new document's startup signal resolves the source transition. Its final
    // input handoff must run after the caller releases saving/search blockers.
    setEditorFocusAllowed(false);
    setInputRestoreError("");
    setInputRestoring(true);
  }

  async function transitionDraftEditor(version: string, draftId?: string, requestedSection = selectedSection) {
    draftTransitionRef.current = {version, draft: draftId, section: requestedSection};
    setDraftTransitionError("");
    const previous = editableSections.find(item => item.key === requestedSection);
    const authored = (item: EditableSection) => ((item as EditableSection & {authored_title?: string}).authored_title || item.title)
      .replace(/^\s*[0-9]+(?:\.[0-9]+)*[.)]?\s+/, "").trim();
    const occurrence = previous ? editableSections.filter(item => authored(item) === authored(previous) && item.level === previous.level).findIndex(item => item.key === previous.key) : 0;
    // The session response already contains its exact section inventory.
    // Resolve this identity there, avoiding a separate document preparation
    // and outline scan before every save/search/section handoff.
    sectionIdentityRef.current = previous ? {title: authored(previous), level: previous.level, occurrence} : undefined;
    const next = requestedSection;
    draftIdRef.current = draftId;
    setReady(false); setRibbonReady(false);
    sessionRef.current = "";
    editorReadinessRef.current = {versionId: version, document: false, tools: false, sectionRequired: false};
    const address = new URL(window.location.href);
    address.pathname = `/documents/${documentId}/versions/${version}/edit`;
    if (draftId) address.searchParams.set("draft", draftId); else address.searchParams.delete("draft");
    if (next) address.searchParams.set("editSection", next); else address.searchParams.delete("editSection");
    address.searchParams.delete("resumeSession");
    if (version !== versionId) address.searchParams.delete("initialMerge");
    window.history.replaceState(window.history.state, "", address.toString());
    setVersionId(version); setSectionKey(next); setDraftEpoch(value => value + 1);
    await waitForSearchReadiness(version);
    prepareTransitionInput();
    draftTransitionRef.current = null;
  }

  async function retryDraftTransition() {
    const target = draftTransitionRef.current;
    if (!target || draftOperationRef.current) return;
    draftOperationRef.current = true; setSaving(true);
    try {
      if (sessionRef.current && !editorLoadError && editorReadinessRef.current.document &&
          editorReadinessRef.current.versionId === target.version) {
        setDraftTransitionError("");
        requestEditorTools(holder.current, sessionRef.current);
        await waitForSearchReadiness(target.version);
        prepareTransitionInput();
        draftTransitionRef.current = null;
      } else await transitionDraftEditor(target.version, target.draft, target.section);
    }
    catch (error) { setDraftTransitionError(error instanceof Error ? error.message : "The saved draft could not be opened."); }
    finally { draftOperationRef.current = false; setSaving(false); }
  }

  async function keepDraftAndLeave() {
    if (draftOperationRef.current) return;
    draftOperationRef.current = true; setLeaving(true);
    try { await draft.synchronize(true); window.location.assign(returnTo); }
    catch (error) { setMessage(error instanceof Error ? error.message : "The draft could not be synchronized. Keep the editor open."); }
    finally { draftOperationRef.current = false; setLeaving(false); }
  }

  async function saveDraftCheckpoint() {
    if (draftOperationRef.current || !ready || !ribbonReady || saving || fieldEditing || tocUpdating || inserting) return;
    draftOperationRef.current = true; setSaving(true);
    try {
      await reviewAndSyncDraft();
      setMessage("Draft saved. Use Save new version to publish your changes.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The draft could not be saved. Keep the editor open and retry.");
    } finally { draftOperationRef.current = false; setSaving(false); }
  }

  async function saveDraftVersion(action: "stay" | "download" | "leave" = "stay") {
    if (draftOperationRef.current || !ready || !ribbonReady || fieldEditing) return;
    draftOperationRef.current = true; setSaving(true); setDraftDownloadError("");
    // Subsection review must own the dialog before publication can continue.
    setShowDraftDownload(false);
    let publicationSucceeded = false;
    try {
      const synced = await reviewAndSyncDraft();
      if (!synced) return;
      setMessage("Publishing a new version… Validating changes and updating the table of contents.");
      const result = await draftRequest(`${api}/editor-drafts/${synced.draft_id}/publish`, {expected_revision: synced.draft_revision});
      publicationSucceeded = true;
      if (result.status === "unchanged") {
        draft.update(result);
        setMessage("Already saved. No document changes were found; no new version was created.");
      } else {
        setMessage(`Saved as version ${result.saved_version_number}.`);
      }
      if (action === "download") {
        const saved = {id: result.saved_version_id, number: result.saved_version_number || synced.base_version_number};
        setPendingPublishedDownload(saved);
        if (await downloadVersion(saved.id)) {
          setPendingPublishedDownload(null); setShowDraftDownload(false);
        } else {
          setDraftDownloadError(`Version v${saved.number} was saved, but its download failed. Retry downloading that saved version.`);
          setShowDraftDownload(true);
        }
      }
      if (action === "leave") { window.location.assign(returnTo); return; }
      if (result.status === "saved") await transitionDraftEditor(result.saved_version_id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The version could not be published. Your draft is preserved.";
      setMessage(message);
      if (error instanceof DraftReviewCancelledError) return;
      if (action === "download" && !publicationSucceeded) {
        setDraftDownloadError(`The new version was not saved, so no download started. ${message}`);
        setShowDraftDownload(true);
      }
      if (draftTransitionRef.current) setDraftTransitionError(message);
    } finally { draftOperationRef.current = false; setSaving(false); }
  }

  async function retryPublishedDownload() {
    if (!pendingPublishedDownload || saving) return;
    setSaving(true); setDraftDownloadError("");
    try {
      if (await downloadVersion(pendingPublishedDownload.id)) {
        setPendingPublishedDownload(null); setShowDraftDownload(false);
      } else setDraftDownloadError(`Version v${pendingPublishedDownload.number} is saved. Its download failed; you can retry without creating another version.`);
    } finally { setSaving(false); }
  }

  async function switchDraftSection(key: string) {
    if (draftOperationRef.current) return;
    draftOperationRef.current = true; setSaving(true);
    try {
      const synced = await reviewAndSyncDraft();
      if (synced) await transitionDraftEditor(versionId, synced.draft_id, key);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The draft section could not be opened.";
      setMessage(message);
      if (draftTransitionRef.current) setDraftTransitionError(message);
    } finally { draftOperationRef.current = false; setSaving(false); }
  }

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
      return true;
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Download failed. Please retry.",
      );
      return false;
    }
  }
  function finishSave(id: string, serverReturnTo?: string) {
    resumedDraftNeedsSaveRef.current = false;
    if (completedRef.current) return;
    completedRef.current = true;
    setSearchSaveError("");
    if (searchPreparationRef.current) {
      searchPreparationRef.current = false;
      void openSearch(id);
      return;
    }
    if (sectionSwitchRef.current) {
      void openSelectedSection(id, sectionSwitchRef.current);
      return;
    }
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
  async function openSelectedSection(
    id: string,
    target: {
      section: EditableSection;
      occurrence: number;
      matchCount: number;
    },
  ) {
    setSaving(true);
    try {
      let sections = editableSections;
      if (id !== versionId) {
        const response = await fetch(`${api}/versions/${id}/editable-sections`, {
          cache: "no-store",
        });
        if (!response.ok)
          throw new Error("Could not load sections from the saved version.");
        sections = await response.json();
      }
      const matches = sections.filter(
        (item) =>
          item.title === target.section.title &&
          item.level === target.section.level,
      );
      if (matches.length !== target.matchCount)
        throw new Error("The matching section headings changed while saving.");
      const section = matches[target.occurrence];
      if (!section)
        throw new Error(
          "The requested section could not be located in the saved version.",
        );
      if (sessionRef.current) {
        const closed = await fetch(
          `${api}/editor-sessions/${sessionRef.current}/discard`,
          { method: "POST" },
        );
        if (!closed.ok)
          throw new Error("Could not close the previous editor session.");
      }
      const destination = new URL(window.location.href);
      destination.pathname = `/documents/${documentId}/versions/${id}/edit`;
      destination.searchParams.set("editSection", section.key);
      destination.searchParams.delete("initialMerge");
      destination.searchParams.delete("resumeSession");
      sectionCache.current.set(id, sections);
      sectionSwitchRef.current = null;
      setReady(false);
      setRibbonReady(false);
      setSaving(false);
      setVersionId(id);
      setSectionKey(section.key);
      window.history.replaceState(window.history.state, "", destination.toString());
    } catch (error) {
      sectionSwitchRef.current = null;
      completedRef.current = false;
      setSaving(false);
      setMessage(
        `${error instanceof Error ? error.message : "Could not switch sections."} Your saved version is available in version history.`,
      );
    }
  }
  function chooseEditableSection(key: string) {
    const section = editableSections.find((item) => item.key === key);
    if (!section || key === selectedSection || saving || !ready || !ribbonReady) return;
    if (draft.current.current) { void switchDraftSection(key); return; }
    const matches = editableSections.filter(
      (item) => item.title === section.title && item.level === section.level,
    );
    const target = {
      section,
      occurrence: matches.indexOf(section),
      matchCount: matches.length,
    };
    setFailedSectionSwitch(null);
    sectionSwitchRef.current = target;
    setMessage("Saving changes before switching sections…");
    if (readOnly || savedVersionId || !editorEverChangedRef.current) {
      setSaving(true);
      void openSelectedSection(savedVersionId || versionId, target);
    } else {
      void saveDocument("switch");
    }
  }
  function cancelInsertion() {
    insertionRef.current = null;
    setInserting(false);
    searchPreparationRef.current = false;
  }
  function resolveSearchReadiness() {
    const current = editorReadinessRef.current;
    const pending = searchReadyRef.current;
    if (pending && pending.versionId === current.versionId && current.document && current.tools) {
      clearTimeout(pending.timer);
      searchReadyRef.current = null;
      pending.resolve();
    }
  }
  function waitForSearchReadiness(id: string) {
    const current = editorReadinessRef.current;
    if (current.versionId === id && current.document && current.tools) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        searchReadyRef.current = null;
        reject(new Error("The document is taking longer to prepare. You can keep waiting or retry opening the editor."));
      }, 300000);
      searchReadyRef.current = { versionId: id, resolve, reject, timer };
    });
  }
  async function reopenSearchVersion(id: string) {
    if (id === versionId) { completedRef.current = false; await waitForSearchReadiness(id); return; }
    const response = await fetch(`${api}/versions/${id}/editable-sections`, { cache: "no-store" });
    if (!response.ok) throw new Error("The replacement was saved, but its editor could not be reopened. Open the latest version from version history.");
    const sections: EditableSection[] = await response.json();
    const nextSection = sections.find(section => section.key === selectedSection)?.key || "";
    if (sessionRef.current) {
      const discarded = await fetch(`${api}/editor-sessions/${sessionRef.current}/discard`, { method: "POST" });
      if (!discarded.ok) throw new Error("The new version was saved, but the previous editor could not be closed. Open the latest version from version history.");
    }
    const destination = new URL(window.location.href);
    destination.pathname = `/documents/${documentId}/versions/${id}/edit`;
    if (nextSection) destination.searchParams.set("editSection", nextSection);
    else destination.searchParams.delete("editSection");
    destination.searchParams.delete("initialMerge");
    destination.searchParams.delete("resumeSession");
    sectionCache.current.set(id, sections);
    setReady(false); setRibbonReady(false); setSaving(false);
    setVersionId(id); setSectionKey(nextSection);
    window.history.replaceState(window.history.state, "", destination.toString());
    await waitForSearchReadiness(id);
    prepareTransitionInput();
  }
  async function openSearch(id: string) {
    if (searchOpeningRef.current) return;
    searchOpeningRef.current = true;
    setSearchOpening(true);
    try {
      await reopenSearchVersion(id);
      setSearchOpen(true);
    } catch (error) {
      completedRef.current = false;
      setSaving(false);
      setMessage(error instanceof Error ? error.message : "Search could not be opened.");
    } finally {
      searchOpeningRef.current = false;
      setSearchOpening(false);
    }
  }
  async function closeSearch() {
    setSearchOpen(false);
    if (!searchReplacementVersion) {
      // A modal makes the whole editor implicitly inert. Restore its existing
      // native caret after the modal is removed, without reopening the document.
      if (!readOnly && fieldBridge.current) {
        setEditorFocusAllowed(false);
        setInputRestoreError("");
        setInputRestoring(true);
      }
      return;
    }
    if (searchOpeningRef.current) return;
    searchOpeningRef.current = true;
    setSearchOpening(true);
    setReplacementReopenError("");
    try {
      // Replacement changes the source behind the editor. Keep its confirmation
      // until Done/Close, then open the updated draft or legacy version once.
      if (replacementReopenError && sessionRef.current && !editorLoadError &&
          editorReadinessRef.current.document && editorReadinessRef.current.versionId === searchReplacementVersion) {
        requestEditorTools(holder.current, sessionRef.current);
        await waitForSearchReadiness(searchReplacementVersion);
        prepareTransitionInput();
        draftTransitionRef.current = null;
      } else if (draft.current.current) await transitionDraftEditor(versionId, draft.current.current.draft_id);
      else await reopenSearchVersion(searchReplacementVersion);
      setSearchReplacementVersion("");
    } catch (error) {
      setReplacementReopenError(error instanceof Error ? error.message : "The saved replacement could not be opened.");
    } finally {
      searchOpeningRef.current = false;
      setSearchOpening(false);
    }
  }
  function checkEditorChanges(): Promise<boolean | undefined> {
    if (!changeCheckCapableRef.current || !fieldBridge.current) return Promise.resolve(undefined);
    return new Promise(resolve => {
      const id = `changes-${Date.now()}-${Math.random()}`;
      const timer = setTimeout(() => {
        changeCheckRef.current = null;
        resolve(undefined);
      }, 3000);
      changeCheckRef.current = { id, resolve, timer };
      fieldBridge.current!.postMessage({ type: "idms-editor-changes-check", sessionId: sessionRef.current, requestId: id }, window.location.origin);
    });
  }
  async function saveInitialDetails() {
    if (!isInitialMerge) return;
    const details = { filename: mergedDocumentName, description: changeSummary };
    if (details.filename === initialDetailsRef.current.filename && details.description === initialDetailsRef.current.description) return;
    const response = await fetch(`${api}/documents/${documentId}/versions/${versionId}/initial-merge-details`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: details.filename || undefined, description: details.description || undefined }),
    });
    if (!response.ok) throw new Error(await response.text());
    initialDetailsRef.current = details;
  }
  async function requestSearch() {
    if (!ready || !ribbonReady || saving || inserting || tocUpdating || fieldEditing || checkingSearchRef.current) return;
    if (draft.current.current) {
      if (draftOperationRef.current) return;
      draftOperationRef.current = true; setSaving(true);
      try { await reviewAndSyncDraft("search"); setSearchOpen(true); }
      catch (error) { setMessage(error instanceof Error ? error.message : "The draft could not be synchronized for search."); }
      finally { draftOperationRef.current = false; setSaving(false); }
      return;
    }
    checkingSearchRef.current = true;
    setSearchSaveError("");
    setSearchOpening(true);
    const session = sessionRef.current;
    try {
      setMessage("Checking for document changes…");
      let revision = editorRevisionRef.current;
      let changed = readOnly || savedVersionId ? false : await checkEditorChanges();
      if (revision !== editorRevisionRef.current) {
        revision = editorRevisionRef.current;
        changed = await checkEditorChanges();
        if (revision !== editorRevisionRef.current) changed = true;
      }
      if (session !== sessionRef.current) return;
      const needsSave = !readOnly && !savedVersionId &&
        (resumedDraftNeedsSaveRef.current || (changed ?? editorEverChangedRef.current));
      if (!needsSave) {
        await saveInitialDetails();
        editorEverChangedRef.current = false;
        setMessage("Document is up to date.");
        await openSearch(savedVersionId || versionId);
        return;
      }
      setSearchOpening(false);
      searchPreparationRef.current = true;
      setMessage("Saving editor changes before opening search and replace…");
      await saveDocument("search");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Search could not be opened.");
    } finally {
      checkingSearchRef.current = false;
      setSearchOpening(false);
    }
  }
  async function insertContent(id: string, request: SectionInsertionRequest) {
    try {
      setMessage("Inserting content at the selected section position…");
      let target = request;
      if (id !== versionId) {
        // Field saves preserve block order, but change the text fingerprint of
        // a position containing a field. Resolve that same block in the save.
        const locations = await fetch(
          `${api}/versions/${id}/insertion-locations`,
          { cache: "no-store" },
        );
        if (!locations.ok)
          throw new Error(
            "Could not verify the insertion position after saving fields.",
          );
        const data: { sections: InsertionSection[] } = await locations.json();
        const section = data.sections.find(
          (item) => item.key === request.section,
        );
        const position = section?.positions.find(
          (item) => item.key.split("-")[0] === request.position.split("-")[0],
        );
        if (!section || !position)
          throw new Error(
            "The selected position changed. Open the saved version and select a position again.",
          );
        target = { ...request, section: section.key, position: position.key };
      }
      const response = await fetch(`${api}/versions/${id}/insert-content`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...target,
          description: changeSummary || undefined,
        }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(
          typeof error?.detail === "string"
            ? error.detail
            : "Content could not be inserted. Check the content and retry.",
        );
      }
      const outcome = await response.json();
      const destination = new URL(window.location.href);
      destination.pathname = `/documents/${documentId}/versions/${outcome.saved_version_id}/edit`;
      destination.searchParams.delete("initialMerge");
      window.location.assign(destination.toString());
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Content could not be inserted. Please retry.",
      );
      completedRef.current = false;
      cancelInsertion();
    }
  }
  function requestInsertion(request: SectionInsertionRequest) {
    if (!ready || !ribbonReady || saving || inserting || tocUpdating || fieldEditing) return;
    insertionRef.current = request;
    setInserting(true);
    if (readOnly || savedVersionId) {
      void insertContent(savedVersionId || versionId, request);
    } else {
      void saveDocument();
    }
  }
  async function saveDocument(
    action: "leave" | "download" | "switch" | "search" = "leave",
  ) {
    if (draft.current.current) { await saveDraftVersion(action === "download" ? "download" : "stay"); return; }
    if (
      !sessionRef.current ||
      mode !== "edit" ||
      readOnly ||
      !ready ||
      !ribbonReady ||
      saving ||
      reviewingSaveRef.current ||
      fieldEditing
    )
      return;
    if (savedVersionId) {
      if (action === "download") downloadVersion(savedVersionId);
      else window.location.assign(returnTo);
      return;
    }
    reviewingSaveRef.current = true;
    setSearchSaveError("");
    const needsReview = masterEditRegions > 0 && Boolean(selectedSection);
    if (action === "search" && needsReview)
      setMessage("Checking subsection headings before opening search and replace…");
    const confirmed = await (headingReviewRef.current?.review(action === "search" ? "search" : "save") ?? Promise.resolve(!needsReview)).finally(() => {
      reviewingSaveRef.current = false;
    });
    reviewingSaveRef.current = false;
    if (confirmed === false) {
      if (needsReview && !headingReviewRef.current)
        setMessage("Subsection review is not ready. Wait for the editor tools and retry Save.");
      else if (action === "search")
        setMessage("Search and replace was not opened. Your changes remain in the editor.");
      sectionSwitchRef.current = null;
      cancelInsertion();
      return;
    }
    downloadAfterSaveRef.current = action === "download";
    returnAfterSaveRef.current = action === "leave";
    if (saveConfirmationTimer.current) clearTimeout(saveConfirmationTimer.current);
    savingRef.current = true;
    setSaving(true);
    pollSessionNowRef.current();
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
      await saveInitialDetails();
      setMessage(
        action === "search"
          ? "Saving changes and updating the table of contents before opening search and replace…"
          : returnAfterSaveRef.current
          ? "Saving document… You will return to the merge workspace automatically."
          : "Saving document…",
      );
      saveTransportRef.current = true;
      const response = await fetch(
        `${api}/editor-sessions/${sessionRef.current}/save`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ description: changeSummary || undefined, snapshot_on_rejection: true }),
        },
      ).catch(() => null);
      if (completedRef.current) return;
      if (!response) {
        setMessage("Save confirmation was interrupted. IDMS is checking whether the save completed…");
        waitForSaveConfirmation();
        return;
      }
      if (!response.ok) throw new Error(await response.text());
      let outcome = (await response.json()) as {
        status?: string;
        message?: string;
        saved_version_id?: string;
      };
      if (outcome.status === "snapshot_required") {
        rejectionRef.current = outcome.message || "";
        setMessage("Preparing the current editor snapshot to retry the rejected save…");
        if (!fieldBridge.current) throw new Error("The editor snapshot tools are not ready. Your draft remains open.");
        const snapshotUrl = await new Promise<string>((resolve, reject) => {
          const id = `export-${Date.now()}-${Math.random()}`;
          const timer = setTimeout(() => {
            exportPendingRef.current = null;
            reject(new Error("The editor snapshot was not ready in time. Your draft remains open; please retry."));
          }, 90000);
          exportPendingRef.current = {id, timer, resolve, reject};
          fieldBridge.current!.postMessage({type: "idms-editor-export-request", sessionId: sessionRef.current, requestId: id}, window.location.origin);
        });
        const retried = await fetch(`${api}/editor-sessions/${sessionRef.current}/save`, {
          method: "POST", headers: {"Content-Type": "application/json"},
          body: JSON.stringify({description: changeSummary || undefined, snapshot_on_rejection: true, snapshot_url: snapshotUrl}),
        });
        if (!retried.ok) throw new Error(await retried.text());
        outcome = await retried.json();
      }
      if (outcome.status === "saved" && outcome.saved_version_id) {
        setSavedVersionId(outcome.saved_version_id);
        setSaving(false);
        finishSave(outcome.saved_version_id);
        return;
      }
      if (outcome.status === "rejected") {
        setSaving(false);
        if (sectionSwitchRef.current) setFailedSectionSwitch(sectionSwitchRef.current);
        sectionSwitchRef.current = null;
        if (action === "search") setSearchSaveError(outcome.message || "The save was rejected.");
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
        if (insertionRef.current || sectionSwitchRef.current || searchPreparationRef.current) {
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
        action === "search"
          ? "Saving changes and refreshing the table of contents before opening search and replace…"
          : "Save is still processing. IDMS is checking for the new version…",
      );
      waitForSaveConfirmation();
    } catch (error) {
      setSaving(false);
      sectionSwitchRef.current = null;
      if (action === "search")
        setSearchSaveError(error instanceof Error ? error.message : "The save could not be completed.");
      cancelInsertion();
      setMessage(
        error instanceof Error
          ? `IDMS could not start the save: ${error.message}`
          : "IDMS could not start the save. Your editor remains open; try again.",
      );
    } finally {
      saveTransportRef.current = false;
    }
  }
  function waitForSaveConfirmation() {
    if (saveConfirmationTimer.current) clearTimeout(saveConfirmationTimer.current);
    saveConfirmationTimer.current = setTimeout(() => {
      if (completedRef.current) return;
      setSaving(false);
      setMessage("IDMS could not confirm the save yet. Keep this editor open and check version history before retrying.");
    }, 180000);
  }
  function leaveAfterSaving() {
    setShowLeaveDialog(false);
    if (draft.current.current) { void saveDraftVersion("leave"); return; }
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
    if (draft.current.current) {
      try { await draftRequest(`${api}/editor-drafts/${draft.current.current.draft_id}/discard`, {}); }
      catch (error) { setMessage(error instanceof Error ? error.message : "The draft could not be discarded."); setLeaving(false); return; }
    }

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
      if (data.type === "idms-editor-focus-request" && event.source && (!editorReadinessRef.current.tools || (inputRestoreRef.current && event.source === fieldBridge.current))) {
        editorFocusBridge.current = event.source as Window;
        setEditorFocusAllowed(true);
      }
      if (data.type === "idms-editor-input-restored" && event.source === fieldBridge.current &&
          inputRestoreRef.current && data.requestId === inputRestoreRef.current.id) {
        clearTimeout(inputRestoreRef.current.timer);
        inputRestoreRef.current = null;
        setInputRestoring(false);
        setInputRestoreError(data.ok === true ? "" : "The editor could not restore keyboard focus. Your open edits are preserved.");
      }
      if (data.type === "idms-fields-ready" && event.source) {
        if (editorReadinessRef.current.sectionRequired && data.sectionReady !== true) return;
        const firstReady = !editorReadinessRef.current.tools;
        fieldBridge.current = event.source as Window;
        changeCheckCapableRef.current = data.changeCheck === true;
        captionMarkersRef.current = data.captionMarkers === true;
        setRibbonReady(true);
        editorReadinessRef.current.tools = true;
        if (firstReady && editorReadinessRef.current.document)
          setMessage(editorReadinessRef.current.sectionRequired
            ? "Document ready. The selected section and marked fields can be changed."
            : "Document ready. Only marked fields can be changed.");
        resolveSearchReadiness();
      }
      if (data.type === "idms-section-activation-error" && event.source && editorReadinessRef.current.sectionRequired) {
        setEditorLoadError("The selected section could not be prepared for editing. Retry opening the editor; your saved draft is preserved.");
      }
      if (data.type === "idms-editor-readiness-error" && event.source && !editorReadinessRef.current.tools) {
        setEditorLoadError("The document is still busy preparing editing. Retry opening the editor; your saved draft is preserved.");
      }
      if ((data.type === "idms-editor-export-result" || data.type === "idms-editor-caption-markers-result") && event.source === fieldBridge.current &&
          data.requestId === exportPendingRef.current?.id) {
        const pending = exportPendingRef.current!;
        if (data.type !== (pending.markersOnly ? "idms-editor-caption-markers-result" : "idms-editor-export-result")) return;
        clearTimeout(pending.timer);
        exportPendingRef.current = null;
        if (data.ok && pending.markersOnly) pending.resolve("");
        else if (data.ok && typeof data.url === "string") pending.resolve(data.url);
        else pending.reject(new Error("The editor could not prepare its current snapshot. Your draft remains open; please retry."));
      }
      if (event.source === fieldBridge.current && data.type === "idms-editor-input") {
        draft.changed();
        editorRevisionRef.current++;
        editorEverChangedRef.current = true;
      }
      if (event.source === fieldBridge.current && data.type === "idms-table-paste-result") {
        if (data.status === "restored")
          setMessage(`Pasted the complete original table, including ${data.drawings} drawing${data.drawings === 1 ? "" : "s"}. Save to keep it.`);
        else if (data.status === "embedded")
          setMessage(`Pasted the table with ${data.drawings} embedded image${data.drawings === 1 ? "" : "s"}. Save to keep it.`);
        else if (data.status === "source_required")
          setMessage("Nothing was pasted: LibreOffice supplied local image links and no matching original table is available here. Open the source document in IDMS and copy the table from there.");
        else if (data.status === "ambiguous")
          setMessage("This table matches several originals with different drawings or formatting. Nothing was pasted. Copy the intended table from inside IDMS to preserve its objects.");
        else if (data.status === "outside")
          setMessage("Place the cursor inside the selected editable section before pasting the table.");
        else if (data.status === "busy")
          setMessage("The editor is busy. Wait for the current action to finish, then paste the table again.");
        else if (data.status === "failed")
          setMessage("The complete table could not be pasted. Nothing was inserted; please retry.");
      }
      if (event.source === fieldBridge.current && data.type === "idms-editor-changes-result" && data.requestId === changeCheckRef.current?.id) {
        const pending = changeCheckRef.current!;
        clearTimeout(pending.timer);
        changeCheckRef.current = null;
        pending.resolve(typeof data.changed === "boolean" ? data.changed : undefined);
      }
      if (data.type === "idms-save-request" && event.source === fieldBridge.current)
        nativeSaveRef.current();
      if (data.type === "idms-section-style-rejected" && event.source === fieldBridge.current)
        setMessage("Add child headings through level 4. At level 4, continue with sibling headings. Save previews their numbering.");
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
      fieldBridge.current = null;
      if (exportPendingRef.current) {
        clearTimeout(exportPendingRef.current.timer);
        exportPendingRef.current.reject(new Error("The editor was closed before its snapshot was ready."));
        exportPendingRef.current = null;
      }
      if (changeCheckRef.current) {
        clearTimeout(changeCheckRef.current.timer);
        changeCheckRef.current.resolve(undefined);
        changeCheckRef.current = null;
      }
      if (searchReadyRef.current) {
        clearTimeout(searchReadyRef.current.timer);
        searchReadyRef.current.reject(new Error("The editor was closed."));
        searchReadyRef.current = null;
      }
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
        <div className="editor-heading">
          <button
            className="back editor-back"
            type="button"
            onClick={() => setShowLeaveDialog(true)}
          >
            <span aria-hidden="true">←</span> Version history
          </button>
          {draft.draft && <p className="muted editor-draft-status" role="status" aria-label="Draft status">
            {draft.syncStatus} · based on v{draft.draft.base_version_number}{draft.draft.has_changes ? " · not published" : ""}
          </p>}
        </div>
        <div className="editor-controls">
          <CommentsToggle
            review={review}
            open={sideOpen}
            unresolved={unresolved}
            onToggle={() => setSideOpen((value) => !value)}
          />
          {mode === "edit" && canSearchReplace && !wholeDocumentView && (
            <button type="button" className="secondary"
              disabled={!ready || !ribbonReady || saving || inserting || tocUpdating || fieldEditing}
              onClick={requestSearch}>Search and replace</button>
          )}
          {failedSectionSwitch && (
            <button type="button" className="secondary" disabled={saving}
              onClick={() => setShowDiscardSectionDialog(true)}>
              Discard session edits and open section
            </button>
          )}
          {mode === "edit" && !wholeDocumentView && editableSections.length > 0 && (
            <label className="editor-summary">
              Editable section
              <select
                aria-label="Editable section"
                value={selectedSection}
                disabled={
                  !ready || !ribbonReady || saving || inserting || tocUpdating || fieldEditing
                }
                onChange={(event) => chooseEditableSection(event.target.value)}
              >
                <option value="" disabled>
                  Choose a section to edit
                </option>
                {editableSections.map((section) => (
                  <option key={section.key} value={section.key}>
                    {"\u00a0\u00a0".repeat(Math.max(0, section.level - 1))}
                    {section.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isInitialMerge && !wholeDocumentView && !savedVersionId && (
            <>
              <label className="editor-summary">
                Merged document name
                <input
                  value={mergedDocumentName}
                  disabled={saving || leaving}
                  onChange={(event) =>
                    { setMergedDocumentName(event.target.value); draft.changed(false); }
                  }
                  maxLength={255}
                  placeholder="Merged document.docx"
                />
              </label>
            </>
          )}
          {mode === "edit" && (!readOnly || draft.draft) && !savedVersionId && (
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
                    disabled={
                      activeAnchorIndex === mergeAnchors.length - 1 ||
                      fieldEditing
                    }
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
                  disabled={saving || leaving}
                  onChange={(event) => { setChangeSummary(event.target.value); draft.changed(false); }}
                  maxLength={1000}
                  placeholder="e.g. Updated deployment requirements"
                />
              </label>
              <button
                type="button"
                className="editor-save"
                disabled={
                  !ready || !ribbonReady || saving || tocUpdating || inserting || fieldEditing
                }
                title={
                  fieldEditing
                    ? headingEditing ? "Finish the subsection review before saving." : "Apply or reload the field value before saving."
                    : undefined
                }
                onClick={() => void saveDocument()}
              >
                {saving ? "Saving…" : draft.draft ? "Save new version" : "Save"}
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
                disabled={
                  !ready || !ribbonReady || saving || tocUpdating || inserting || fieldEditing
                }
                onClick={() => {
                  if (draft.current.current) setShowDraftDownload(true);
                  else void saveDocument("download");
                }}
              >
                Download clean DOCX
              </button>
            </>
          )}
          {mode === "view" && !wholeDocumentView && fields && fields.count > 0 && (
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
          {!draft.draft && (mode === "view" || readOnly) && (
            <a
              className="editor-download"
              href={`/api/v1/documents/${documentId}/versions/${versionId}/download-clean`}
            >
              Download clean DOCX
            </a>
          )}
        </div>
      </header>
      {recoverableDrafts.filter(item => item.draft_id !== draft.draft?.draft_id).length > 0 && (
        <aside className="feedback" aria-label="Saved drafts">
          <p>Previously saved drafts are available. Published versions are unchanged.</p>
          {recoverableDrafts.filter(item => item.draft_id !== draft.draft?.draft_id).map(item => <a key={item.draft_id}
            href={`/documents/${documentId}/versions/${item.base_version_id}/edit?mode=edit&draft=${item.draft_id}`}>
            Resume draft based on v{item.base_version_number}
          </a>)}
        </aside>
      )}
      <div className="editor-info">
        <p className="muted editor-status" role="status">{message}</p>
        {fields && !wholeDocumentView && (
          <FieldNotice
            fields={fields}
            masterEditRegions={masterEditRegions}
            readOnly={mode === "view" || readOnly}
          />
        )}
      </div>
      {searchSaveError && (
        <div className="feedback error" role="alert">
          <p><strong>Search and replace could not open because the document was not saved.</strong></p>
          <p>{searchSaveError} Your current edits remain in the editor.</p>
          <button type="button" disabled={!ready || !ribbonReady || saving || searchOpening || fieldEditing}
            onClick={() => void requestSearch()}>Retry save and open search</button>{" "}
          <button type="button" className="secondary" onClick={() => setSearchSaveError("")}>Keep editing</button>
        </div>
      )}
      {sectionInsertions && mode === "edit" && (
        <SectionInsertion
          api={api}
          versionId={versionId}
          disabled={
            !ready || !ribbonReady || saving || inserting || tocUpdating || fieldEditing
          }
          onInsert={requestInsertion}
        />
      )}
      {fields && !wholeDocumentView && (
        <FieldNavigator
          items={fields.items}
          sessionId={sessionRef.current}
          autoLocate={!activeAnchor && !selectedSection}
          editable={mode === "edit" && !readOnly && ready && ribbonReady && !saving && !savedVersionId && !inputRestoring && !inputRestoreError}
          onEditingChange={setFieldEditing}
        />
      )}
      {mode === "edit" && !readOnly && masterEditRegions > 0 && selectedSection && (
        <SectionHeadingEditor
          ref={headingReviewRef}
          enabled={ready && ribbonReady && !saving && !savedVersionId && !readOnly && !fieldValueEditing && !tocUpdating && !inserting && !inputRestoring && !inputRestoreError}
          sessionId={sessionRef.current}
          parentLevel={editableSections.find(section => section.key === selectedSection)?.level ?? 9}
          parentTitle={editableSections.find(section => section.key === selectedSection)?.title ?? "the selected section"}
          onEditingChange={setHeadingEditing}
        />
      )}
      {searchOpen && <SearchReplaceDialog
        api={api} versionId={versionId} sectionKey={selectedSection}
        draftId={draft.draft?.draft_id} draftRevision={draft.draft?.draft_revision}
        historyHref={`/documents/${documentId}/versions`}
        createdBy={query.get("actor") || undefined}
        sectionTitle={editableSections.find(section => section.key === selectedSection)?.title || ""}
        onClose={() => void closeSearch()} onSaved={(message, id, revision) => {
          setMessage(message);
          if (draft.current.current && revision !== undefined) {
            draft.update({...draft.current.current, draft_revision: revision, has_changes: true});
            setSearchReplacementVersion(versionId);
          } else setSearchReplacementVersion(id);
        }}
      />}
      <div className="wf-doc-row">
      <div className="editor-frame" aria-busy={editorCovered}>
        <div ref={holder} inert={editorInert} style={{ height: "100%" }} />
        {editorCovered && (
          <div className="editor-loading" role="status">
            {inputRestoreError ? <>
              <span>{inputRestoreError}</span>
              <button type="button" onClick={() => {
                setEditorFocusAllowed(false); setInputRestoreError(""); setInputRestoring(true);
              }}>Retry restoring editor</button>
            </> : draftTransitionError ? <>
              <span>{draftTransitionError} Your saved draft or published version is preserved.</span>
              <button type="button" onClick={() => void retryDraftTransition()}>Retry opening editor</button>
            </> : replacementReopenError ? (
              <>
                <span>{replacementReopenError} Your replacement is saved.</span>
                <button type="button" onClick={() => void closeSearch()}>Retry opening saved version</button>
                <a href={`/documents/${documentId}/versions/${searchReplacementVersion}/edit?mode=edit`}>Open saved version</a>
              </>
            ) : editorLoadError ? (
              <>
                <span>{editorLoadError}</span>
                <button type="button" onClick={() => window.location.reload()}>
                  Retry
                </button>
                {draftIdRef.current && <>
                  <a href={`${api}/editor-drafts/${draftIdRef.current}/recovery`}>Download editor recovery copy</a>
                  <button type="button" onClick={() => {
                    const address = new URL(window.location.href); address.searchParams.set("checkpointOnly", "1");
                    window.location.assign(address.toString());
                  }}>Open last validated draft</button>
                </>}
              </>
            ) : (
              <>
                <span className="button-spinner" aria-hidden="true" />
                {inputRestoring ? "Loading editor tools…" : searchReplacementVersion
                  ? draft.draft ? "Opening the updated draft and preparing editor tools…" : "Opening the saved replacement and preparing editor tools…"
                  : searchOpening
                  ? "Checking document changes and preparing search and replace…"
                  : sectionSwitchRef.current && saving
                  ? `Opening “${sectionSwitchRef.current.section.title}”… Saving current changes first.`
                  : saving ? draft.draft ? "Synchronizing the draft or publishing the requested version…" : "Saving changes and updating document numbering and the table of contents…"
                  : ready ? "Loading editor tools…"
                  : editorSlow ? "Still loading document…" : "Loading document…"}

              </>
            )}
          </div>
        )}
      </div>
      {sideOpen && review && (
        <CommentsSide
          review={review}
          versionId={versionId}
          onClose={() => setSideOpen(false)}
          onCountsChanged={setUnresolved}
        />
      )}
      </div>
      {showDraftDownload && draft.draft && <div className="leave-dialog-backdrop" role="presentation">
        <section className="leave-dialog" role="dialog" aria-modal="true" aria-labelledby="draft-download-title">
          <h2 id="draft-download-title">Download clean DOCX</h2>
          <p>{pendingPublishedDownload
            ? `Version v${pendingPublishedDownload.number} was saved. Retry downloading that saved version; this will not create another version.`
            : `Save the current draft as a new version and download it, or download the last saved version v${draft.draft.base_version_number}. Background autosave preserves your draft separately.`}</p>
          {draftDownloadError && <p role="alert">{draftDownloadError}</p>}
          {saving && <p role="status">Saving the version and preparing its download…</p>}
          <div className="leave-dialog-actions">
            <button type="button" className="secondary" disabled={saving} onClick={() => setShowDraftDownload(false)}>Cancel</button>
            {pendingPublishedDownload
              ? <button type="button" disabled={saving} onClick={() => void retryPublishedDownload()}>Retry download v{pendingPublishedDownload.number}</button>
              : <>
                <button type="button" className="secondary" disabled={saving} onClick={() => {setShowDraftDownload(false); void downloadVersion(draft.draft!.base_version_id);}}>Download last saved version</button>
                <button type="button" disabled={saving} onClick={() => void saveDraftVersion("download")}>Save new version &amp; download</button>
              </>}
          </div>
        </section>
      </div>}
      {showDiscardSectionDialog && failedSectionSwitch && (
        <div className="leave-dialog-backdrop" role="presentation">
          <section className="leave-dialog" role="dialog" aria-modal="true"
            aria-labelledby="discard-section-title">
            <h2 id="discard-section-title">Discard unsaved edits and open this section?</h2>
            <p>The changes in this editor session, including field values, will be lost. The existing saved document version will remain unchanged.</p>
            <div className="leave-dialog-actions">
              <button type="button" className="secondary"
                onClick={() => setShowDiscardSectionDialog(false)}>Keep editing</button>
              <button type="button" className="delete-document" disabled={saving}
                onClick={() => {
                  setShowDiscardSectionDialog(false);
                  void openSelectedSection(versionId, failedSectionSwitch);
                  setFailedSectionSwitch(null);
                }}>Discard edits and open section</button>
            </div>
          </section>
        </div>
      )}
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
            {fieldEditing && (
              <p>
                Cancel this dialog and apply or reload the field value before
                saving.
              </p>
            )}
            <div className="leave-dialog-actions">
              <button
                type="button"
                className="secondary"
                disabled={leaving}
                onClick={() => setShowLeaveDialog(false)}
              >
                Cancel
              </button>
              {draft.draft && <button type="button" className="secondary"
                disabled={leaving || saving || fieldEditing} onClick={() => void keepDraftAndLeave()}>
                Keep draft &amp; leave
              </button>}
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
                {saving ? "Saving…" : draft.draft ? "Save new version & leave" : "Save and leave"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

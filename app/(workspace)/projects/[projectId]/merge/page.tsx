"use client";
import { DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  createMergeJob,
  deleteGeneratedMerge,
  getJob,
  getMergeResults,
  getOutline,
  listDocuments,
  previewMerge,
} from "../../../../../lib/api/projects";
import type {
  Diagnostic,
  Document,
  MergePreview,
  MergeResult,
  OutlineNode,
  SourceSectionChoice,
} from "../../../../../types/contracts";
import { SourceSectionRow } from "../../../../../components/merge/source-section-row";
import { SectionHierarchy } from "../../../../../components/merge/section-hierarchy";
import { insertedHeadingDepth } from "../../../../../lib/heading-depth";
import { ActivityProgress } from "../../../../../components/activity-progress";
import { DocumentFileIcon } from "../../../../../components/document-file-icon";
import { DashboardIcon } from "../../../../../components/dashboard-icon";
import { warmDocumentEditor } from "../../../../../lib/warm-document-editor";
import {
  branchNodes,
  wholeBranch,
  changeContent,
  selectionContext,
  splitSelection,
  type ContentScope,
} from "../../../../../lib/source-selection";
type Selection = {
  document: Document;
  node: OutlineNode;
  includedSections: SourceSectionChoice[];
  destination: string | null;
  position: "before" | "after";
  resolutionOptions: {
    inherit_heading_format: boolean;
    adopt_heading_style: boolean;
    adopt_heading_font: boolean;
    adopt_heading_size: boolean;
    adopt_heading_colour: boolean;
    adopt_heading_emphasis: boolean;
    adopt_heading_paragraph_format: boolean;
    renumber_manual_headings: boolean;
    promote_to_top_level: boolean;
    promote_to_parent_level: boolean;
    normalise_tables: boolean;
  };
};
type ContentCandidate = Pick<
  Selection,
  "document" | "node" | "includedSections"
> & { overrideKeys?: string[] };

const defaultResolutionOptions: Selection["resolutionOptions"] = {
  inherit_heading_format: true,
  adopt_heading_style: true,
  adopt_heading_font: true,
  adopt_heading_size: true,
  adopt_heading_colour: true,
  adopt_heading_emphasis: true,
  adopt_heading_paragraph_format: true,
  renumber_manual_headings: true,
  promote_to_top_level: false,
  promote_to_parent_level: false,
  normalise_tables: true,
};

function outlineTitle(node: OutlineNode): string {
  return (
    (node.display_title ?? node.title) +
    (["unresolved", "unavailable"].includes(node.label_status ?? "")
      ? " · numbering unresolved"
      : "")
  );
}

export default function MergePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [sectionSearch, setSectionSearch] = useState("");
  const [docs, setDocs] = useState<Document[]>([]),
    [outlines, setOutlines] = useState<Record<string, OutlineNode[]>>({}),
    [selected, setSelected] = useState<Selection[]>([]),
    [open, setOpen] = useState<string | null>(null),
    [message, setMessage] = useState(""),
    [previewResult, setPreview] = useState<MergePreview | null>(null),
    [previewPlanKey, setPreviewPlanKey] = useState(""),
    [results, setResults] = useState<MergeResult[]>([]),
    [checking, setChecking] = useState(false),
    [merging, setMerging] = useState(false),
    [mergeFinished, setMergeFinished] = useState(false),
    [mergeProgress, setMergeProgress] = useState(0),
    [mergeStage, setMergeStage] = useState("Generating merged document"),
    [mergedDocumentName, setMergedDocumentName] = useState(""),
    [initialMergeDescription, setInitialMergeDescription] = useState(""),
    [deletingMergeDocumentId, setDeletingMergeDocumentId] = useState<
      string | null
    >(null),
    [placementCandidate, setPlacementCandidate] =
      useState<ContentCandidate | null>(null),
    [dragged, setDragged] = useState<ContentCandidate | null>(null),
    [dropTarget, setDropTarget] = useState<string | null>(null);
  const deletingMergeRef = useRef<string | null>(null);
  const mergePollTimerRef = useRef<number | null>(null);
  const mergePollGenerationRef = useRef(0);
  useEffect(
    () => () => {
      mergePollGenerationRef.current += 1;
      if (mergePollTimerRef.current !== null)
        window.clearInterval(mergePollTimerRef.current);
    },
    [projectId],
  );
  const master = useMemo(() => docs.find((d) => d.role === "master"), [docs]);
  const sources = docs.filter(
    (d) => d.role === "source" || d.role === "master_candidate",
  );
  const masterOutline = master ? (outlines[master.id] ?? []) : [];
  const planKey = JSON.stringify([
    master?.version_id,
    selected,
    placementCandidate,
  ]);
  const planKeyRef = useRef(planKey);
  planKeyRef.current = planKey;
  const preview = previewResult;
  const currentPreview = previewPlanKey === planKey ? previewResult : null;
  const masterEditingPlan = { master_version_id: master?.version_id };
  const hasSelections = selected.length > 0;
  function immediateParent(
    destination: string | null,
  ): OutlineNode | undefined {
    const target = masterOutline.find((node) => node.node_key === destination);
    return target?.parent_node_key
      ? masterOutline.find((node) => node.node_key === target.parent_node_key)
      : undefined;
  }
  function parentLevelError(selection: Selection): string | null {
    if (!selection.resolutionOptions.promote_to_parent_level) return null;
    if (immediateParent(selection.destination)) return null;
    const target = masterOutline.find(
      (node) => node.node_key === selection.destination,
    );
    return target?.level === 1
      ? `Destination “${outlineTitle(target)}” is a top-level heading and has no parent. Choose “Same heading level” or “New numbered chapter”.`
      : "Choose a destination with an immediate parent heading.";
  }
  const invalidParentLevel = selected.some(
    (selection) => !!parentLevelError(selection),
  );
  const headingDepths = selected.map((selection, index) => {
    const verified = currentPreview?.diagnostics.find(
      (finding) =>
        finding.code === "compatibility.heading_depth" &&
        finding.operation_index === index,
    );
    if (
      verified?.master_value &&
      Number.isInteger(Number(verified.master_value))
    )
      return Number(verified.master_value);
    return insertedHeadingDepth(
      selection.node,
      selection.includedSections,
      outlines[selection.document.id] ?? [],
      masterOutline.find((node) => node.node_key === selection.destination),
      immediateParent(selection.destination),
      selection.resolutionOptions,
    );
  });
  const unsupportedDepth = headingDepths.some((depth) => depth > 4);
  const blockingFindings = (currentPreview?.diagnostics ?? []).filter(
    (finding) => finding.severity === "error",
  );
  const invalidPlacement =
    invalidParentLevel || unsupportedDepth || blockingFindings.length > 0;
  const compatibilityGroups = useMemo(() => {
    const groups = new Map<number, Diagnostic[]>();
    for (const finding of preview?.diagnostics ?? []) {
      if (!finding.code.startsWith("compatibility.")) continue;
      const index = finding.operation_index ?? 0;
      groups.set(index, [...(groups.get(index) ?? []), finding]);
    }
    return [...groups.entries()];
  }, [preview]);
  useEffect(() => {
    listDocuments(projectId)
      .then(async (values) => {
        setDocs(values);
        const m = values.find((d) => d.role === "master");
        if (m) {
          const masterNodes = await getOutline(m.id);
          setOutlines((v) => ({ ...v, [m.id]: masterNodes }));
        }
        setResults(await getMergeResults(projectId));
      })
      .catch(() => setMessage("Merge workspace could not be loaded."));
  }, [projectId]);
  async function load(doc: Document) {
    if (!outlines[doc.id]) {
      const nodes = await getOutline(doc.id);
      setOutlines((v) => ({ ...v, [doc.id]: nodes }));
    }
    setOpen((v) => (v === doc.id ? null : doc.id));
  }
  function removeChoices(
    items: Selection[],
    document: Document,
    keys: Set<string>,
  ) {
    const nodes = outlines[document.id] ?? [];
    return items.flatMap((item) =>
      item.document.id !== document.id
        ? [item]
        : splitSelection(
            nodes,
            item.node,
            item.includedSections.filter(
              (choice) => !keys.has(choice.node_key),
            ),
          ).map((part) => ({ ...item, ...part })),
    );
  }
  function toggle(document: Document, node: OutlineNode, checked: boolean) {
    setSourceScope(document, node, checked ? "subtree" : "omit");
  }
  function setSourceScope(
    document: Document,
    node: OutlineNode,
    scope: ContentScope,
  ) {
    setPreview(null);
    const nodes = outlines[document.id] ?? [];
    const contains = (outer: OutlineNode, inner: OutlineNode) =>
      outer.block_index <= inner.block_index &&
      outer.end_block_index >= inner.end_block_index;
    const keys = new Set(
      scope === "omit"
        ? [node.node_key]
        : branchNodes(nodes, node).map((n) => n.node_key),
    );
    const owners = selected.filter(
      (s) => s.document.id === document.id && contains(s.node, node),
    );
    const owner =
      owners.find((s) =>
        s.includedSections.some((c) => c.node_key === node.node_key),
      ) ?? owners.sort((a, b) => b.node.block_index - a.node.block_index)[0];
    const pending =
      placementCandidate?.document.id === document.id
        ? placementCandidate
        : null;
    if (
      pending &&
      (contains(pending.node, node) || contains(node, pending.node) || !owner)
    ) {
      const context = selectionContext(nodes, pending.node, node);
      const includedSections = changeContent(
        nodes,
        context,
        pending.includedSections,
        node,
        scope,
      );
      const overrideKeys = [
        ...new Set([
          ...(pending.overrideKeys ??
            branchNodes(nodes, pending.node).map((n) => n.node_key)),
          ...keys,
        ]),
      ];
      setPlacementCandidate(
        includedSections.length
          ? { document, node: context, includedSections, overrideKeys }
          : null,
      );
      if (!includedSections.length)
        setSelected((items) =>
          removeChoices(items, document, new Set(overrideKeys)),
        );
    } else if (owner) {
      const choices = changeContent(
        nodes,
        owner.node,
        owner.includedSections,
        node,
        scope,
      );
      setSelected((items) =>
        items.flatMap((item) => {
          if (item.document.id !== document.id) return [item];
          const included =
            item === owner
              ? choices
              : item.includedSections.filter((c) => !keys.has(c.node_key));
          return splitSelection(nodes, item.node, included).map((part) => ({
            ...item,
            ...part,
          }));
        }),
      );
    } else if (scope === "exclude" || scope === "omit") {
      setSelected((items) => removeChoices(items, document, keys));
    } else {
      setPlacementCandidate({
        document,
        node,
        includedSections: changeContent(nodes, node, [], node, scope),
        overrideKeys: [...keys],
      });
    }
    setMessage(
      scope === "omit"
        ? `Excluded “${outlineTitle(node)}”; checked children stay included.`
        : scope === "exclude"
          ? `Excluded “${outlineTitle(node)}” and its descendants.`
          : `Content selection updated for “${outlineTitle(node)}”. Place any pending selection in the master.`,
    );
  }
  function upsertSelection(
    candidate: ContentCandidate,
    destination: string | null,
    position: "before" | "after",
  ) {
    setPreview(null);
    const nodes = outlines[candidate.document.id] ?? [];
    const keys = new Set(
      candidate.overrideKeys ??
        branchNodes(nodes, candidate.node).map((n) => n.node_key),
    );
    setSelected((items) => {
      const existing = items.find(
        (item) =>
          item.document.id === candidate.document.id &&
          item.node.node_key === candidate.node.node_key,
      );
      const owner =
        existing ??
        items.find(
          (item) =>
            item.document.id === candidate.document.id &&
            item.includedSections.some((c) =>
              candidate.includedSections.some(
                (choice) => choice.node_key === c.node_key,
              ),
            ),
        );
      const additions = splitSelection(
        nodes,
        candidate.node,
        candidate.includedSections,
      ).map((part) => ({
        document: candidate.document,
        ...part,
        destination,
        position,
        resolutionOptions: owner?.resolutionOptions ?? defaultResolutionOptions,
      }));
      if (existing)
        return items.flatMap((item) =>
          item === existing
            ? additions
            : removeChoices([item], candidate.document, keys),
        );
      return [...removeChoices(items, candidate.document, keys), ...additions];
    });
    setPlacementCandidate(null);
    setMessage(
      `Placed ${candidate.includedSections.length} included section(s) ${position} the selected master heading.`,
    );
  }
  function candidateFor(
    document: Document,
    node: OutlineNode,
  ): ContentCandidate {
    const nodes = outlines[document.id] ?? [];
    const keys = new Set(branchNodes(nodes, node).map((n) => n.node_key));
    const included = visibleChoices(document).filter((choice) =>
      keys.has(choice.node_key),
    );
    return {
      document,
      node,
      includedSections: included.length ? included : wholeBranch(nodes, node),
      overrideKeys: [...keys],
    };
  }
  function visibleChoices(document: Document) {
    const nodes = outlines[document.id] ?? [];
    const pending =
      placementCandidate?.document.id === document.id
        ? placementCandidate
        : null;
    const overridden = new Set(
      pending
        ? (pending.overrideKeys ??
            branchNodes(nodes, pending.node).map((n) => n.node_key))
        : [],
    );
    return [
      ...selected
        .filter((s) => s.document.id === document.id)
        .flatMap((s) => s.includedSections)
        .filter((c) => !overridden.has(c.node_key)),
      ...(pending?.includedSections ?? []),
    ];
  }
  function chooseForPlacement(document: Document, node: OutlineNode) {
    const candidate = candidateFor(document, node);
    setPlacementCandidate(candidate);
    setMessage(
      `${candidate.includedSections.length} checked section(s) ready. Click a master heading to place them after it, or drag them to a gap.`,
    );
  }
  function placeCandidate(
    destination: string | null,
    position: "before" | "after",
  ) {
    if (placementCandidate)
      upsertSelection(placementCandidate, destination, position);
  }
  function startDrag(event: DragEvent, document: Document, node: OutlineNode) {
    if (merging) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    // The browser drag payload is the source of truth at drop time. React state
    // updates from dragstart are asynchronous, so relying on `dragged` alone
    // can leave an earlier checkbox placement in the insertion plan.
    event.dataTransfer.setData(
      "application/x-idms-outline-section",
      JSON.stringify({ documentId: document.id, nodeKey: node.node_key }),
    );
    event.dataTransfer.setData("text/plain", `${document.id}:${node.node_key}`);
    const candidate = candidateFor(document, node);
    setDragged(candidate);
    setPlacementCandidate(candidate);
    setMessage(
      `Drag ${candidate.includedSections.length} checked section(s) to a labelled master gap. The gap label is the exact insertion point.`,
    );
  }
  function allowDrop(event: DragEvent, target: string) {
    if (merging) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget(target);
  }
  function leaveDrop(event: DragEvent) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null))
      setDropTarget(null);
  }
  function candidateFromDrag(event: DragEvent) {
    try {
      const data = event.dataTransfer.getData(
        "application/x-idms-outline-section",
      );
      if (data) {
        const { documentId, nodeKey } = JSON.parse(data) as {
          documentId: string;
          nodeKey: string;
        };
        const document = sources.find((item) => item.id === documentId);
        const node = document
          ? outlines[document.id]?.find((item) => item.node_key === nodeKey)
          : undefined;
        if (document && node) {
          return candidateFor(document, node);
        }
      }
    } catch {
      // Fall back to the current drag state for browsers that do not retain a
      // custom MIME type during a same-page drag.
    }
    return dragged;
  }
  function dropOn(
    event: DragEvent,
    destination: string | null,
    position: "before" | "after",
  ) {
    event.preventDefault();
    event.stopPropagation();
    if (merging) return;
    const candidate = candidateFromDrag(event);
    if (candidate) {
      upsertSelection(candidate, destination, position);
      const destinationTitle = destination
        ? masterOutline.find((node) => node.node_key === destination)?.title
        : "the start of the document";
      setMessage(
        `Planned ${candidate.includedSections.length} checked section(s) ${position} “${destinationTitle}”.`,
      );
    } else {
      setMessage(
        "That drop could not identify the source section. Drag it again from its source row.",
      );
    }
    setDragged(null);
    setDropTarget(null);
  }
  const operations = () =>
    selected.map((s, sort_order) => ({
      source_version_id: s.document.version_id,
      source_node_key: s.node.node_key,
      included_sections: s.includedSections,
      destination_node_key: s.destination,
      position: s.position,
      sort_order,
      resolution_options: s.resolutionOptions,
    }));
  function setResolution(
    operationIndex: number,
    key: keyof Selection["resolutionOptions"],
    enabled: boolean,
  ) {
    setSelected((items) =>
      items.map((item, index) =>
        index === operationIndex
          ? {
              ...item,
              resolutionOptions: { ...item.resolutionOptions, [key]: enabled },
            }
          : item,
      ),
    );
    setMessage(
      "Compatibility choices updated. The checked adjustments will be applied to the new immutable merge.",
    );
  }
  function setInsertionLevel(index: number, value: string) {
    setPreview(null);
    setSelected((items) =>
      items.map((item, n) =>
        n === index
          ? {
              ...item,
              resolutionOptions: {
                ...item.resolutionOptions,
                promote_to_top_level: value === "top",
                promote_to_parent_level: value === "parent",
              },
            }
          : item,
      ),
    );
  }
  function setDestination(index: number, destination: string) {
    setPreview(null);
    setSelected((items) =>
      items.map((item, n) =>
        n === index ? { ...item, destination: destination || null } : item,
      ),
    );
  }
  async function check() {
    if (invalidParentLevel || unsupportedDepth) return;
    const requestedPlan = planKey;
    setChecking(true);
    setMessage(
      "Checking compatibility… Large DOCX files can take up to two minutes.",
    );
    try {
      const result = await previewMerge(
        projectId,
        operations(),
        masterEditingPlan,
      );
      if (planKeyRef.current !== requestedPlan) return;
      setPreview(result);
      setPreviewPlanKey(requestedPlan);
      setMessage(
        result.diagnostics.some((finding) => finding.severity === "error")
          ? "Resolve the highlighted placement issues before merging."
          : "Compatibility results are shown below.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Compatibility check failed.",
      );
    } finally {
      setChecking(false);
    }
  }
  async function merge() {
    if (!master || !hasSelections || invalidPlacement) return;
    const requestedPlan = planKey;
    const requestedOperations = operations();
    if (!currentPreview) {
      setChecking(true);
      setMessage(
        "Checking heading placement and compatibility before merging…",
      );
      try {
        const result = await previewMerge(
          projectId,
          requestedOperations,
          masterEditingPlan,
        );
        if (planKeyRef.current !== requestedPlan) {
          setMessage(
            "The insertion plan changed during the check. Review it and create the merge again.",
          );
          return;
        }
        setPreview(result);
        setPreviewPlanKey(requestedPlan);
        if (
          result.diagnostics.some((finding) => finding.severity === "error")
        ) {
          setMessage(
            "Resolve the highlighted placement issues before merging.",
          );
          return;
        }
      } catch (error) {
        setMessage(
          error instanceof Error
            ? error.message
            : "Heading placement could not be checked. Try again.",
        );
        return;
      } finally {
        setChecking(false);
      }
    }
    setMerging(true);
    setMergeProgress(5);
    setMergeStage("Preparing merge");
    const generation = ++mergePollGenerationRef.current;
    warmDocumentEditor();
    try {
      const job = await createMergeJob(projectId, requestedOperations, {
        ...masterEditingPlan,
        generated_filename: mergedDocumentName.trim() || undefined,
        initial_description: initialMergeDescription.trim() || undefined,
      });
      if (generation !== mergePollGenerationRef.current) return;
      setMessage("Merge queued. Waiting for the generated document…");
      let polling = false;
      let reconnecting = false;
      const poll = async () => {
        if (polling || generation !== mergePollGenerationRef.current) return;
        polling = true;
        try {
          const status = await getJob(job.id);
          if (generation !== mergePollGenerationRef.current) return;
          if (reconnecting) {
            setMessage(
              "Connection restored. Waiting for the generated document…",
            );
            reconnecting = false;
          }
          if (status.status === "queued")
            setMergeProgress((value) => Math.max(value, 10));
          if (status.stage === "staging")
            setMergeProgress((value) => Math.max(value, 25));
          if (status.stage === "merging")
            setMergeProgress((value) => Math.max(value, 55));
          if (status.stage === "refreshing_toc") {
            setMergeStage(
              "Refreshing table of contents and lists (large documents can take several minutes)",
            );
            setMergeProgress((value) => Math.max(value, 70));
          }
          if (status.stage === "persisting")
            setMergeProgress((value) => Math.max(value, 80));
          if (status.status === "completed") {
            // Loading the saved result can also fail temporarily. Keep polling
            // this same job until both its status and its result are available.
            const savedResults = await getMergeResults(projectId);
            if (generation !== mergePollGenerationRef.current) return;
            window.clearInterval(timer);
            mergePollTimerRef.current = null;
            setMergeProgress(100);
            setResults(savedResults);
            setMerging(false);
            // The completed merge is immutable. Keeping its former plan and
            // compatibility choices on screen suggests they still apply.
            setSelected([]);
            setPreview(null);
            setPlacementCandidate(null);
            setDragged(null);
            setDropTarget(null);
            setOpen(null);
            setMergeFinished(true);
            setMessage(
              "Merge complete and saved as a new version. Open it to review and update the table of contents.",
            );
          }
          if (status.status === "failed") {
            window.clearInterval(timer);
            mergePollTimerRef.current = null;
            setMergeProgress(0);
            setMerging(false);
            setMessage(
              status.error_code === "merge_toc_refresh_failed"
                ? "Merge stopped while updating the table of contents and verifying its page numbers. No new version was saved."
                : status.error_code === "merge_validation_failed"
                  ? "Merge stopped because document validation checks failed. No new version was saved."
                  : status.error_code === "merge_plan_invalid"
                    ? "The saved merge plan could not be verified. Review your selections and submit a new merge."
                    : "Merge failed. Review your selections and try again.",
            );
          }
        } catch {
          if (generation !== mergePollGenerationRef.current) return;
          // Losing a status response does not stop the server-side merge.
          // Retain progress and block duplicate submissions while reconnecting.
          reconnecting = true;
          setMessage(
            "Connection interrupted while checking the merge. Retrying automatically; your merge is still being tracked.",
          );
        } finally {
          polling = false;
        }
      };
      const timer = window.setInterval(poll, 2000);
      mergePollTimerRef.current = timer;
      void poll();
    } catch (error) {
      setMerging(false);
      setMergeProgress(0);
      setMessage(
        error instanceof Error ? error.message : "Merge could not be started.",
      );
    }
  }
  async function removeGeneratedMerge(result: MergeResult) {
    if (deletingMergeRef.current === result.generated_document_id) return;
    if (
      !confirm(
        "Permanently delete this merged document and all of its generated versions, exports, and stored files? Original master and source DOCX files will be kept.",
      )
    )
      return;
    deletingMergeRef.current = result.generated_document_id;
    setDeletingMergeDocumentId(result.generated_document_id);
    try {
      await deleteGeneratedMerge(projectId, result.generated_document_id);
      setResults((items) =>
        items.filter(
          (item) => item.generated_document_id !== result.generated_document_id,
        ),
      );
      setMessage(
        "Merged document and its stored files were permanently deleted.",
      );
    } catch {
      setMessage(
        "The merged document could not be deleted. No database records were removed.",
      );
    } finally {
      deletingMergeRef.current = null;
      setDeletingMergeDocumentId(null);
    }
  }
  function startAnotherMerge() {
    setMergeFinished(false);
    setMergeProgress(0);
    setMessage("Select headings to create another merged document.");
  }
  return (
    <main className="merge-shell compose-studio">
      <nav className="compose-topbar" aria-label="Workspace navigation">
        <a href="/dashboard">Document Composition Workspace</a>
        <label>
          <DashboardIcon name="search" />
          <input
            aria-label="Search sections"
            placeholder="Search sections…"
            value={sectionSearch}
            onChange={(event) => setSectionSearch(event.target.value)}
          />
        </label>
        <span className="project-avatar" aria-label="IDMS workspace">
          ID
        </span>
      </nav>
      <header className="merge-header">
        <a className="back" href={`/projects/${projectId}`}>
          <span>←</span> Back to workspace
        </a>
        <div className="merge-title-row">
          <div>
            <h1>Compose your final document</h1>
            <p className="merge-intro">
              Add reviewed source sections to the master without changing the
              original files.
            </p>
          </div>
          <div
            className="merge-progress"
            aria-label="Document composition workflow"
          >
            <span>
              1 <em>Upload</em>
            </span>
            <span>
              2 <em>Review</em>
            </span>
            <strong>
              3 <em>Merge</em>
            </strong>
          </div>
        </div>
      </header>
      <div className="merge-layout">
        <aside className="compose-sidebar">
          <section className="source-pane compose-source-files">
            <div className="pane-heading">
              <span className="compose-panel-icon">
                <DashboardIcon name="file" />
              </span>
              <div>
                <h2>Source documents</h2>
                <p>Parsed and available for section selection.</p>
              </div>
              <span className="pane-count">{sources.length}</span>
            </div>
            {!sources.length && (
              <p className="merge-empty">
                No source documents are available. Return to the workspace to
                add one.
              </p>
            )}
            {sources.map((doc) => (
              <section
                className={`source-card ${open === doc.id ? "source-card-active" : ""}`}
                key={doc.id}
              >
                <button
                  type="button"
                  onClick={() => load(doc)}
                  aria-expanded={open === doc.id}
                >
                  <span className="word-file-icon" aria-hidden="true">
                    <DocumentFileIcon filename={doc.filename} />
                  </span>
                  <span>
                    <strong>{doc.filename}</strong>
                    <small>
                      {outlines[doc.id]?.length ?? 0} sections ·{" "}
                      {open === doc.id ? "Hide" : "View"}
                    </small>
                  </span>
                </button>
              </section>
            ))}
          </section>
          <section className="source-pane compose-parsed">
            <div className="pane-heading">
              <span className="compose-panel-icon">
                <DashboardIcon name="layers" />
              </span>
              <div>
                <h2>Parsed sections</h2>
                <p>Select sections to include in the master document.</p>
              </div>
            </div>
            <label className="compose-section-search">
              <DashboardIcon name="search" />
              <input
                aria-label="Filter parsed sections"
                placeholder="Search sections…"
                value={sectionSearch}
                onChange={(event) => setSectionSearch(event.target.value)}
              />
            </label>
            {placementCandidate && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setPlacementCandidate(null);
                  setDragged(null);
                  setPreview(null);
                }}
              >
                Cancel pending placement
              </button>
            )}
            {!open && (
              <p className="merge-empty">
                Choose a source document to view its sections.
              </p>
            )}
            {sources
              .filter((doc) => doc.id === open)
              .map((doc) => (
                <div className="parsed-section-list" key={doc.id}>
                  {outlines[doc.id]
                    ?.filter(
                      (node) =>
                        !sectionSearch ||
                        branchNodes(outlines[doc.id] ?? [], node).some(
                          (child) =>
                            outlineTitle(child)
                              .toLowerCase()
                              .includes(sectionSearch.toLowerCase()),
                        ),
                    )
                    .map((node) => (
                      <SourceSectionRow
                        key={node.node_key}
                        node={node}
                        nodes={outlines[doc.id] ?? []}
                        choices={visibleChoices(doc)}
                        title={outlineTitle(node)}
                        active={
                          placementCandidate?.document.id === doc.id &&
                          placementCandidate.includedSections.some(
                            (choice) => choice.node_key === node.node_key,
                          )
                        }
                        disabled={merging}
                        onToggle={(checked) => toggle(doc, node, checked)}
                        onScope={(scope) => setSourceScope(doc, node, scope)}
                        onChoose={() => chooseForPlacement(doc, node)}
                        onDragStart={(event) => startDrag(event, doc, node)}
                        onDragEnd={() => {
                          setDragged(null);
                          setDropTarget(null);
                        }}
                      />
                    ))}
                </div>
              ))}
          </section>
        </aside>
        <section className="master-pane">
          <div className="master-heading">
            <div>
              <p className="compose-map-label">
                <DashboardIcon name="file" />
                Master document map
              </p>
              <h2>{master?.filename ?? "No master selected"}</h2>
              <p>
                Drop a source section onto a heading to insert after it, or use
                a labelled gap to choose the insertion point. Choose any
                editable master section after opening the merged document in the
                editor.
              </p>
            </div>
            <span className="compose-map-count">
              <DashboardIcon name="layers" />
              {masterOutline.length} sections
            </span>
          </div>
          <section className={`master-paper ${dragged ? "is-dragging" : ""}`}>
            {!master && (
              <p className="merge-empty">
                Choose a master document in the workspace before planning a
                merge.
              </p>
            )}
            {master && !masterOutline.length && (
              <p className="merge-empty">
                The master outline is loading, or no headings were found.
              </p>
            )}
            {masterOutline.map((node, index) => (
              <div key={node.node_key}>
                {index === 0 && (
                  <div
                    className={`master-drop-zone ${dropTarget === `before:${node.node_key}` ? "is-drop-target" : ""}`}
                    onDragOver={(event) =>
                      allowDrop(event, `before:${node.node_key}`)
                    }
                    onDragLeave={leaveDrop}
                    onDrop={(event) => dropOn(event, node.node_key, "before")}
                  >
                    Drop before {outlineTitle(node)}
                  </div>
                )}
                <div
                  className={`master-node ${placementCandidate ? "master-node-selectable" : ""} ${dropTarget === `after:${node.node_key}` ? "is-drop-target" : ""}`}
                  style={{ marginLeft: (node.level - 1) * 16 }}
                  onDragOver={(event) =>
                    allowDrop(event, `after:${node.node_key}`)
                  }
                  onDragLeave={leaveDrop}
                  onDrop={(event) => dropOn(event, node.node_key, "after")}
                  onClick={() => placeCandidate(node.node_key, "after")}
                  title={
                    placementCandidate
                      ? "Click to insert the selected source section after this heading"
                      : undefined
                  }
                >
                  <strong>{outlineTitle(node)}</strong>
                  <small>
                    Master blocks {node.block_index + 1}–
                    {node.end_block_index + 1}
                  </small>
                  {selected
                    .filter((s) => s.destination === node.node_key)
                    .map((s) => (
                      <mark key={s.document.id + s.node.node_key}>
                        {s.position}: {outlineTitle(s.node)}
                      </mark>
                    ))}
                </div>
                <div
                  className={`master-drop-zone ${dropTarget === `after:${node.node_key}` ? "is-drop-target" : ""}`}
                  onDragOver={(event) =>
                    allowDrop(event, `after:${node.node_key}`)
                  }
                  onDragLeave={leaveDrop}
                  onDrop={(event) => dropOn(event, node.node_key, "after")}
                >
                  Drop after {outlineTitle(node)}
                </div>
              </div>
            ))}
            {merging && (
              <div
                className="merge-operation-progress master-merge-progress"
                aria-label={`Merge progress: ${mergeProgress}%`}
              >
                <ActivityProgress label={mergeStage || "Merge progress"} value={mergeProgress} />
              </div>
            )}
          </section>
          {!mergeFinished && (
            <section className="insertion-plan">
              <div className="plan-heading">
                <div>
                  <p className="eyebrow">INSERTION PLAN</p>
                  <h2>
                    {selected.length
                      ? `${selected.length} selected section${selected.length === 1 ? "" : "s"}`
                      : "No sections selected"}
                  </h2>
                </div>
                {selected.length > 0 && (
                  <span className="selection-status">
                    {invalidPlacement
                      ? "Heading level needs attention"
                      : "Ready to review"}
                  </span>
                )}
              </div>
              {selected.length > 0 && (
                <p className="pane-help" role="note">
                  Heading numbers are recalculated in document order, and the
                  TOC follows the new numbers. “Same heading level” keeps the
                  destination’s heading depth, not its existing numbers. “Same
                  level as immediate parent” places the section before or after
                  that parent’s complete section. Adding a numbered chapter
                  before Introduction can change 1 to 2 and 1.2.2 to 2.2.2.
                  Final numbers depend on the entire insertion plan.
                </p>
              )}
              {!selected.length && (
                <p className="merge-empty">
                  Select a source heading to build an ordered insertion plan.
                </p>
              )}
              {selected.map((s, i) => (
                <div className="plan-row" key={s.document.id + s.node.node_key}>
                  <span>{i + 1}</span>
                  <div>
                    <strong>{outlineTitle(s.node)}</strong>
                    <small>{s.document.filename}</small>
                    <details className="selection-content" open>
                      <summary>
                        {s.includedSections.length} included section
                        {s.includedSections.length === 1 ? "" : "s"} · Review
                        content
                      </summary>
                      <SectionHierarchy
                        sections={s.includedSections.map((choice) => {
                          const node = outlines[s.document.id]?.find(
                            (n) => n.node_key === choice.node_key,
                          );
                          return {
                            ...choice,
                            title: node?.title,
                            level: node?.level,
                            parent_node_key: node?.parent_node_key,
                          };
                        })}
                      />
                      {branchNodes(
                        outlines[s.document.id] ?? [],
                        s.node,
                      ).filter(
                        (n) =>
                          !s.includedSections.some(
                            (c) => c.node_key === n.node_key,
                          ),
                      ).length > 0 && (
                        <small>
                          Excluded:{" "}
                          {branchNodes(outlines[s.document.id] ?? [], s.node)
                            .filter(
                              (n) =>
                                !s.includedSections.some(
                                  (c) => c.node_key === n.node_key,
                                ),
                            )
                            .map((n) => n.title)
                            .join("; ")}
                        </small>
                      )}
                    </details>
                    {parentLevelError(s) && (
                      <small className="plan-level-error" role="alert">
                        {parentLevelError(s)}
                      </small>
                    )}
                    {s.resolutionOptions.promote_to_parent_level &&
                      immediateParent(s.destination) && (
                        <small>
                          {s.position === "before" ? "Before" : "After"} parent:{" "}
                          {outlineTitle(immediateParent(s.destination)!)}
                        </small>
                      )}
                  </div>
                  <select
                    value={s.position}
                    onChange={(e) => {
                      setPreview(null);
                      setSelected((v) =>
                        v.map((x, n) =>
                          n === i
                            ? {
                                ...x,
                                position: e.target.value as "before" | "after",
                              }
                            : x,
                        ),
                      );
                    }}
                  >
                    <option value="after">After</option>
                    <option value="before">Before</option>
                  </select>
                  <select
                    value={
                      s.resolutionOptions.promote_to_top_level
                        ? "top"
                        : s.resolutionOptions.promote_to_parent_level
                          ? "parent"
                          : "sibling"
                    }
                    aria-label="Inserted section level"
                    onChange={(e) => setInsertionLevel(i, e.target.value)}
                  >
                    <option value="sibling">
                      Same heading level — renumbers
                    </option>
                    <option value="top">
                      New numbered chapter — shifts later numbers
                    </option>
                    <option value="parent">
                      Same level as immediate parent
                    </option>
                  </select>
                  <select
                    value={s.destination ?? ""}
                    onChange={(e) => setDestination(i, e.target.value)}
                  >
                    <option value="">End of document</option>
                    {masterOutline.map((n) => (
                      <option key={n.node_key} value={n.node_key}>
                        {outlineTitle(n)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="remove-selection"
                    onClick={() => {
                      setPreview(null);
                      setSelected((items) =>
                        items.filter((_, index) => index !== i),
                      );
                    }}
                  >
                    Remove
                  </button>
                  <div className="plan-placement-feedback" aria-live="polite">
                    {!parentLevelError(s) &&
                      !blockingFindings.some(
                        (finding) => finding.operation_index === i,
                      ) &&
                      headingDepths[i] > 4 && (
                        <p className="plan-level-error" role="alert">
                          {`This selection would reach heading level ${headingDepths[i]}. Merge supports a maximum of 4 heading levels. Choose a higher destination or exclude deeper child sections.`}
                        </p>
                      )}
                    {blockingFindings
                      .filter((finding) => finding.operation_index === i)
                      .map((finding) => (
                        <p
                          className="plan-level-error"
                          role="alert"
                          key={finding.code}
                        >
                          {finding.message}
                        </p>
                      ))}
                  </div>
                </div>
              ))}
            </section>
          )}
          {results.length > 0 && (
            <section className="merge-diagnostics compose-saved-results">
              <p className="eyebrow">MERGED DOCUMENT</p>
              {results.map((result) => (
                <div
                  className="merged-document-result"
                  key={`${result.generated_document_id}:${result.generated_version_id}`}
                >
                  {result.generated_version_number != null && (
                    <strong>
                      <DashboardIcon name="layers" />
                      Saved merge · Version {result.generated_version_number}
                    </strong>
                  )}
                  <a
                    className="editor-link"
                    href={`/documents/${result.generated_document_id}/versions/${result.generated_version_id}/edit?mode=edit&anchor=${encodeURIComponent(result.editor_anchor_ids[0] ?? "")}&anchors=${encodeURIComponent(result.editor_anchor_ids.join(","))}&initialMerge=1&returnTo=${encodeURIComponent(`/projects/${projectId}/merge`)}`}
                  >
                    <DashboardIcon name="edit" />
                    Open saved merge in document editor →
                  </a>
                  <details className="saved-insertions">
                    <summary>Selected insertions</summary>
                    {result.insertions?.length ? (
                      <ol>
                        {result.insertions.map((insertion, index) => (
                          <li
                            key={`${insertion.source_version_id}:${insertion.source_node_key}:${index}`}
                          >
                            <strong>
                              {insertion.source_title ??
                                "Section details unavailable"}
                            </strong>
                            {insertion.included_sections && (
                              <details className="selection-content" open>
                                <summary>
                                  {insertion.included_sections.length} included
                                  section
                                  {insertion.included_sections.length === 1
                                    ? ""
                                    : "s"}
                                </summary>
                                <SectionHierarchy
                                  sections={insertion.included_sections}
                                />
                                {!!insertion.excluded_sections?.length && (
                                  <small>
                                    Excluded:{" "}
                                    {insertion.excluded_sections.join("; ")}
                                  </small>
                                )}
                              </details>
                            )}
                            {insertion.source_filename && (
                              <small>
                                {insertion.source_filename}
                                {insertion.source_version_number != null &&
                                  ` · Version ${insertion.source_version_number}`}
                              </small>
                            )}
                            <span>
                              {insertion.destination_node_key
                                ? `${insertion.position === "before" ? "Before" : "After"} ${insertion.heading_mode === "parent" ? (insertion.destination_parent_title ?? "the immediate parent") : (insertion.destination_title ?? "the saved destination")}`
                                : "At end of document"}
                              {" · "}
                              {insertion.heading_mode === "chapter"
                                ? "New numbered chapter"
                                : insertion.heading_mode === "parent"
                                  ? "Same level as immediate parent"
                                  : "Same heading level"}
                            </span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <small>
                        Insertion details are unavailable for this older merge.
                      </small>
                    )}
                  </details>
                  <small>
                    {result.editor_anchor_ids.length} inserted section
                    {result.editor_anchor_ids.length === 1 ? "" : "s"}; use the
                    up/down controls in the editor to review each one.
                  </small>
                  {result.preservation_status === "passed" && (
                    <small>
                      Original document structure passed preservation checks.
                    </small>
                  )}
                  {result.toc_refresh_status === "pending_layout" && (
                    <small>
                      Table of contents refresh required: update it in the
                      editor to recalculate entries and page numbers.
                    </small>
                  )}
                  {result.toc_refresh_status === "updated_with_layout" && (
                    <small>
                      Table of contents page numbers were verified against the
                      exported file using the server’s LibreOffice and fonts.
                      Another editor or different fonts can change pagination;
                      update the TOC there after editing.
                    </small>
                  )}
                  <button
                    type="button"
                    className="secondary delete-document"
                    disabled={
                      deletingMergeDocumentId === result.generated_document_id
                    }
                    onClick={() => removeGeneratedMerge(result)}
                  >
                    {deletingMergeDocumentId === result.generated_document_id
                      ? "Deleting merged document…"
                      : "Delete merged document"}
                  </button>
                </div>
              ))}
              {mergeFinished && (
                <button
                  type="button"
                  className="secondary start-another-merge"
                  onClick={startAnotherMerge}
                >
                  Create another merge
                </button>
              )}
            </section>
          )}
          {!mergeFinished && preview && (
            <section className="merge-diagnostics">
              <p className="eyebrow">COMPATIBILITY RESULTS</p>
              <p className="compatibility-guidance">
                Choose the formatting adjustments to apply. Required safeguards
                are kept on to preserve a valid master document.
              </p>
              {compatibilityGroups.length || preview.warnings.length ? (
                <>
                  {compatibilityGroups.map(([operationIndex, findings]) => (
                    <article
                      className="compatibility-section"
                      key={operationIndex}
                    >
                      <h3>Selection {operationIndex + 1}</h3>
                      <div className="compatibility-table-wrap">
                        <table className="compatibility-table">
                          <thead>
                            <tr>
                              <th scope="col">Property</th>
                              <th scope="col">Source section</th>
                              <th scope="col">Master / merge result</th>
                              <th scope="col">Apply</th>
                            </tr>
                          </thead>
                          <tbody>
                            {findings.map((finding) => (
                              <tr key={finding.code}>
                                <th scope="row">
                                  {finding.code
                                    .replace("compatibility.", "")
                                    .replaceAll("_", " ")}
                                </th>
                                <td>{finding.source_value ?? "—"}</td>
                                <td>
                                  <strong>{finding.master_value ?? "—"}</strong>
                                  <span>
                                    {finding.merge_effect ?? finding.message}
                                  </span>
                                </td>
                                <td>
                                  {finding.resolution_key &&
                                  !finding.resolution_required ? (
                                    <label className="compatibility-choice">
                                      <input
                                        type="checkbox"
                                        checked={
                                          selected[operationIndex]
                                            ?.resolutionOptions[
                                            finding.resolution_key as keyof Selection["resolutionOptions"]
                                          ] ??
                                          finding.resolution_default ??
                                          true
                                        }
                                        onChange={(event) =>
                                          setResolution(
                                            operationIndex,
                                            finding.resolution_key as keyof Selection["resolutionOptions"],
                                            event.target.checked,
                                          )
                                        }
                                        aria-label={
                                          (selected[operationIndex]
                                            ?.resolutionOptions[
                                            finding.resolution_key as keyof Selection["resolutionOptions"]
                                          ] ??
                                          finding.resolution_default ??
                                          true)
                                            ? `Apply ${finding.code.replace("compatibility.", "").replaceAll("_", " ")}`
                                            : `Do not apply ${finding.code.replace("compatibility.", "").replaceAll("_", " ")}; keep source formatting`
                                        }
                                        title={
                                          (selected[operationIndex]
                                            ?.resolutionOptions[
                                            finding.resolution_key as keyof Selection["resolutionOptions"]
                                          ] ??
                                          finding.resolution_default ??
                                          true)
                                            ? "Apply adjustment"
                                            : "Do not apply; keep source formatting"
                                        }
                                      />
                                    </label>
                                  ) : finding.resolution_required ? (
                                    <small className="compatibility-required">
                                      Required
                                    </small>
                                  ) : (
                                    <small className="compatibility-required">
                                      Info
                                    </small>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </article>
                  ))}
                  {preview.warnings.length > 0 && (
                    <p className="compatibility-warnings">
                      Warnings: {preview.warnings.join(" ")}
                    </p>
                  )}
                </>
              ) : (
                <p className="compatibility-pass">
                  Passed: no warnings or conflicts reported.
                </p>
              )}
            </section>
          )}
          {!mergeFinished && (
            <section
              className="merge-metadata"
              aria-label="Initial merged version details"
            >
              <div>
                <h3>
                  <DashboardIcon name="file" />
                  Version details
                </h3>
                <p className="muted">Name and describe version 1.</p>
              </div>
              <label>
                Merged document name
                <input
                  value={mergedDocumentName}
                  onChange={(event) =>
                    setMergedDocumentName(event.target.value)
                  }
                  maxLength={255}
                  placeholder={"e.g. Final proposal.docx"}
                />
              </label>
              <label>
                Version 1 summary
                <textarea
                  value={initialMergeDescription}
                  onChange={(event) =>
                    setInitialMergeDescription(event.target.value)
                  }
                  maxLength={1000}
                  placeholder="e.g. Approved merge notes"
                  rows={2}
                />
              </label>
            </section>
          )}
          {!mergeFinished && (
            <footer className="merge-actions">
              <p role="status" aria-live="polite">
                {message ||
                  "Select headings, map insertion points, then verify compatibility."}
              </p>
              <button
                type="button"
                className="secondary"
                disabled={
                  !hasSelections ||
                  invalidParentLevel ||
                  unsupportedDepth ||
                  !!placementCandidate ||
                  checking ||
                  merging
                }
                onClick={check}
              >
                {checking ? "Checking…" : "Check compatibility"}
              </button>
              <button
                type="button"
                disabled={
                  !master ||
                  !hasSelections ||
                  invalidPlacement ||
                  !!placementCandidate ||
                  checking ||
                  merging
                }
                onClick={merge}
              >
                {merging
                  ? "Creating merge…"
                  : `Create merge (${selected.length})`}
              </button>
            </footer>
          )}
        </section>
      </div>
    </main>
  );
}

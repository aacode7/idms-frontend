"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorText, type ImportResult } from "../../lib/api/client";
import {
  assignEditorByScope,
  createDocument,
  createFromMappings,
  deleteDocument,
  importDocuments,
  listAllRevisions,
  listDocuments,
  setNumbers,
  setPlannedDates,
  statusLabels,
  type DocumentFilters,
  type DocumentRow,
  type DocumentStatus,
  type RevisionListRow,
} from "../../lib/api/documents";
import { listMappings, type Mapping } from "../../lib/api/mappings";
import { listScopes, type SimpleEntry } from "../../lib/api/master-data";
import { closedReason, type Project } from "../../lib/api/projects";
import { listMembers, type ProjectMember } from "../../lib/api/team";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog } from "../admin/page-frame";
import { dayText, Dialog, DueText, StagePill, timeText } from "./doc-ui";

type Panel = "add" | "mappings" | "import" | "dates" | "editor" | null;

/** The project's document list (FRS 3.6): planning and creating documents. */
export function ProjectDocuments({ project }: { project: Project }) {
  const { can } = useAuth();
  // A project that is on hold, completed or archived can only be viewed and exported.
  const open = !closedReason(project);
  const canCreate = open && can("document_list", "create", project.id);
  const canEdit = open && can("document_list", "edit", project.id);
  const canDelete = open && can("document_list", "delete", project.id);

  const [filters, setFilters] = useState<DocumentFilters>({});
  const [latestOnly, setLatestOnly] = useState(true);
  const [rows, setRows] = useState<DocumentRow[] | null>(null);
  const [revisions, setRevisions] = useState<RevisionListRow[] | null>(null);
  const [scopes, setScopes] = useState<SimpleEntry[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [toDelete, setToDelete] = useState<DocumentRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(() => {
    setError("");
    listDocuments(project.id, filters)
      .then((list) => {
        setRows(list);
        setSelected((current) => current.filter((id) => list.some((row) => row.id === id)));
      })
      .catch((failure) => {
        setRows([]);
        setError(errorText(failure, "Documents could not be loaded."));
      });
  }, [project.id, filters]);

  useEffect(load, [load]);
  useEffect(() => {
    if (!latestOnly && !revisions)
      listAllRevisions(project.id)
        .then(setRevisions)
        .catch((failure) => setError(errorText(failure, "Revisions could not be loaded.")));
  }, [latestOnly, revisions, project.id]);
  useEffect(() => {
    listScopes().then(setScopes).catch(() => undefined);
    listMembers(project.id).then(setMembers).catch(() => undefined);
  }, [project.id]);

  const editors = members.filter(
    (member) => member.is_active && (member.workflow_role === "editor" || member.workflow_role === "project_manager"),
  );
  const done = (message: string) => {
    setPanel(null);
    setNotice(message);
    setRevisions(null);
    load();
  };

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteDocument(toDelete.id);
      setToDelete(null);
      done(`${toDelete.name} was deleted.`);
    } catch (failure) {
      setDeleteError(errorText(failure, "The document could not be deleted."));
    } finally {
      setDeleting(false);
    }
  }

  const allSelected = Boolean(rows?.length) && selected.length === rows?.length;

  return (
    <section className="admin-card project-wide" aria-labelledby="documents-title">
      <div className="doc-head">
        <h2 id="documents-title">Documents</h2>
        {canCreate && (
          <div className="admin-row-actions">
            <button type="button" className="secondary" onClick={() => setPanel("import")}>
              Import from Excel
            </button>
            <button type="button" className="secondary" onClick={() => setPanel("editor")}>
              Assign editor by scope
            </button>
            <button type="button" className="secondary" onClick={() => setPanel("mappings")}>
              Add from mappings
            </button>
            <button type="button" className="admin-primary" onClick={() => setPanel("add")}>
              ＋ Add document
            </button>
          </div>
        )}
      </div>

      <div className="loc-toolbar projects-toolbar">
        <select
          aria-label="Document status"
          value={filters.status ?? ""}
          onChange={(event) => setFilters({ ...filters, status: event.target.value as DocumentStatus | "" })}
        >
          <option value="">All statuses</option>
          {(Object.keys(statusLabels) as DocumentStatus[]).map((status) => (
            <option key={status} value={status}>
              {statusLabels[status]}
            </option>
          ))}
        </select>
        <select
          aria-label="Scope"
          value={filters.scope_id ?? ""}
          onChange={(event) => setFilters({ ...filters, scope_id: event.target.value })}
        >
          <option value="">All scopes</option>
          {scopes.map((scope) => (
            <option key={scope.id} value={scope.id}>
              {scope.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Assigned to"
          value={filters.assigned_to_id ?? ""}
          onChange={(event) => setFilters({ ...filters, assigned_to_id: event.target.value })}
        >
          <option value="">Anyone</option>
          {members.map((member) => (
            <option key={member.user_id} value={member.user_id}>
              {member.name}
            </option>
          ))}
        </select>
        <label className="admin-check">
          <input
            type="checkbox"
            checked={Boolean(filters.overdue)}
            onChange={(event) => setFilters({ ...filters, overdue: event.target.checked || undefined })}
          />
          Overdue only
        </label>
        <label className="admin-check">
          <input type="checkbox" checked={latestOnly} onChange={(event) => setLatestOnly(event.target.checked)} />
          Latest revisions only
        </label>
        {canEdit && selected.length > 0 && (
          <button type="button" className="secondary" onClick={() => setPanel("dates")}>
            Set planned date ({selected.length})
          </button>
        )}
      </div>

      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-notice admin-notice-ok" role="status">
          {notice}
        </p>
      )}
      {!rows && <p className="admin-muted">Loading documents…</p>}

      {rows && latestOnly && rows.length === 0 && (
        <p className="loc-empty">
          {filters.status || filters.scope_id || filters.assigned_to_id || filters.overdue
            ? "No document matches these filters."
            : "No documents yet."}
        </p>
      )}

      {rows && latestOnly && rows.length > 0 && (
        <div className="projects-table-wrap">
          <table className="loc-table projects-table doc-table">
            <thead>
              <tr>
                {canEdit && (
                  <th scope="col">
                    <input
                      type="checkbox"
                      aria-label="Select all documents"
                      checked={allSelected}
                      onChange={(event) => setSelected(event.target.checked ? rows.map((row) => row.id) : [])}
                    />
                  </th>
                )}
                <th scope="col">Document</th>
                <th scope="col">Numbers</th>
                <th scope="col">Rev</th>
                <th scope="col">Stage</th>
                <th scope="col">With</th>
                <th scope="col">Due</th>
                <th scope="col">Planned submission</th>
                {canDelete && (
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={row.overdue ? "doc-row-overdue" : undefined}>
                  {canEdit && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
                        checked={selected.includes(row.id)}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id),
                          )
                        }
                      />
                    </td>
                  )}
                  <td>
                    <a className="projects-name" href={`/documents/${row.id}`}>
                      {row.name}
                    </a>
                    <small className="loc-muted">{row.scope ?? "No scope"}</small>
                  </td>
                  <td>
                    {row.needs_numbers ? (
                      <span className="doc-needs">Numbers needed</span>
                    ) : (
                      <>
                        {row.yokogawa_number}
                        <small className="loc-muted">{row.purchaser_number}</small>
                      </>
                    )}
                  </td>
                  <td>{row.revision ?? "—"}</td>
                  <td>
                    <StagePill row={row} />
                  </td>
                  <td>
                    {row.assigned_to ?? "—"}
                    {row.editor && row.editor !== row.assigned_to && (
                      <small className="loc-muted">Editor: {row.editor}</small>
                    )}
                  </td>
                  <td>
                    <DueText row={row} />
                  </td>
                  <td>{dayText(row.planned_submission_date)}</td>
                  {canDelete && (
                    <td className="admin-actions-cell">
                      {row.status !== "finalized" && (
                        <button
                          type="button"
                          className="danger-link"
                          onClick={() => {
                            setDeleteError("");
                            setToDelete(row);
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!latestOnly && (
        <div className="projects-table-wrap">
          {!revisions ? (
            <p className="admin-muted">Loading revisions…</p>
          ) : (
            <table className="loc-table projects-table">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Revision</th>
                  <th scope="col">Created</th>
                  <th scope="col">Current</th>
                </tr>
              </thead>
              <tbody>
                {revisions.map((row) => (
                  <tr key={row.revision_id}>
                    <td>
                      <a className="projects-name" href={`/documents/${row.document_id}`}>
                        {row.name}
                      </a>
                    </td>
                    <td>{row.revision}</td>
                    <td>{timeText(row.created_at)}</td>
                    <td>{row.is_current ? "Yes" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {panel === "add" && (
        <AddDocument
          project={project}
          scopes={scopes}
          editors={editors}
          onClose={() => setPanel(null)}
          onDone={(row) => done(`${row.name} was added and assigned to ${row.editor ?? "nobody yet"}.`)}
        />
      )}
      {panel === "mappings" && (
        <FromMappings
          project={project}
          scopes={scopes}
          editors={editors}
          onClose={() => setPanel(null)}
          onDone={(count, failed) =>
            done(
              `${count} ${count === 1 ? "document was" : "documents were"} added from mappings.` +
                (failed.length ? ` Numbers were not saved for ${failed.join(", ")}; set them with each document's Numbers button.` : ""),
            )
          }
        />
      )}
      {panel === "import" && (
        <ImportDocuments projectId={project.id} onClose={() => setPanel(null)} onDone={done} />
      )}
      {panel === "dates" && (
        <PlannedDates
          projectId={project.id}
          documentIds={selected}
          onClose={() => setPanel(null)}
          onDone={(count) => {
            setSelected([]);
            done(`The planned date of ${count} ${count === 1 ? "document" : "documents"} was set.`);
          }}
        />
      )}
      {panel === "editor" && (
        <EditorByScope
          projectId={project.id}
          scopes={scopes}
          editors={editors}
          onClose={() => setPanel(null)}
          onDone={(count) => done(`${count} ${count === 1 ? "document" : "documents"} now have that Editor.`)}
        />
      )}
      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          confirmLabel="Delete document"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>Its sections, revisions, comments and history are deleted. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure, fallback));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

// The same rule the server uses for document numbers.
const NUMBER_FORMAT = /^[A-Za-z0-9][A-Za-z0-9._/\- ]{0,99}$/;

/** Why these numbers cannot be used, or "" when they look fine. The server
 * still checks that they are unique. */
function numberProblem(yokogawa: string, purchaser: string, name?: string): string {
  const where = name ? ` for ${name}` : "";
  if (!yokogawa.trim() || !purchaser.trim()) return `Enter the Yokogawa and purchaser document numbers${where}.`;
  for (const [label, value] of [["Yokogawa document number", yokogawa], ["Purchaser document number", purchaser]] as const)
    if (!NUMBER_FORMAT.test(value.trim()))
      return `${label}${where} may use letters, digits, spaces and . _ / - and must start with a letter or digit.`;
  return "";
}

function Buttons({ busy, label, onClose }: { busy: boolean; label: string; onClose: () => void }) {
  return (
    <div>
      <button className="secondary" type="button" disabled={busy} onClick={onClose}>
        Cancel
      </button>
      <button className="admin-primary" disabled={busy}>
        {busy ? "Working…" : label}
      </button>
    </div>
  );
}

function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p className="delete-error" role="alert">
      {error}
    </p>
  ) : null;
}

function PersonOptions({ people }: { people: ProjectMember[] }) {
  return (
    <>
      {people.map((person) => (
        <option key={person.user_id} value={person.user_id}>
          {person.name}
        </option>
      ))}
    </>
  );
}

function AddDocument({
  project,
  scopes,
  editors,
  onClose,
  onDone,
}: {
  project: Project;
  scopes: SimpleEntry[];
  editors: ProjectMember[];
  onClose: () => void;
  onDone: (row: DocumentRow) => void;
}) {
  const [name, setName] = useState("");
  const [scopeId, setScopeId] = useState("");
  const [date, setDate] = useState("");
  const [editorId, setEditorId] = useState("");
  const [mappingId, setMappingId] = useState("");
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [yokogawa, setYokogawa] = useState("");
  const [purchaser, setPurchaser] = useState("");
  // Set when the document was added but the server refused its numbers.
  const [created, setCreated] = useState<DocumentRow | null>(null);
  const { busy, error, run } = useSubmit();

  useEffect(() => {
    listMappings({ active: true, customer_type_id: project.customer_type_id ?? undefined })
      .then(setMappings)
      .catch(() => setMappings([]));
  }, [project.customer_type_id]);

  return (
    <Dialog title="Add a document" onClose={() => (created ? onDone(created) : onClose())}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(async () => {
            const problem = numberProblem(yokogawa, purchaser);
            if (problem) throw new ApiError(problem, 422);
            const row =
              created ??
              (await createDocument(project.id, {
                name: name.trim(),
                scope_id: scopeId || null,
                planned_submission_date: date || null,
                editor_id: editorId || null,
                mapping_id: mappingId || null,
              }));
            try {
              onDone(await setNumbers(row.id, { yokogawa_number: yokogawa.trim(), purchaser_number: purchaser.trim() }));
            } catch (failure) {
              setCreated(row);
              throw new ApiError(
                `${row.name} was added, but its numbers were not saved: ${errorText(failure, "the server refused them.")} Correct them and save again.`,
                422,
              );
            }
          }, "The document could not be added.");
        }}
      >
        <div className="admin-form">
          <label htmlFor="doc-name">Document name</label>
          <input id="doc-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={300} required autoFocus disabled={Boolean(created)} />
          <label htmlFor="doc-yokogawa">Yokogawa document number</label>
          <input id="doc-yokogawa" value={yokogawa} onChange={(event) => setYokogawa(event.target.value)} maxLength={100} required />
          <label htmlFor="doc-purchaser">Purchaser document number</label>
          <input id="doc-purchaser" value={purchaser} onChange={(event) => setPurchaser(event.target.value)} maxLength={100} required />
          <p className="admin-field-hint">
            The Yokogawa number must be unique in the whole system, the purchaser number within this project.
          </p>
          <label htmlFor="doc-mapping">Start from a mapping</label>
          <select
            id="doc-mapping"
            disabled={Boolean(created)}
            value={mappingId}
            onChange={(event) => {
              setMappingId(event.target.value);
              const mapping = mappings.find((row) => row.id === event.target.value);
              if (mapping && !name.trim()) setName(mapping.document_name);
              if (mapping && !scopeId && mapping.scopes[0]) setScopeId(mapping.scopes[0].id);
            }}
          >
            <option value="">No mapping (start empty)</option>
            {mappings.map((row) => (
              <option key={row.id} value={row.id}>
                {row.document_name} ({row.item_count} sections)
              </option>
            ))}
          </select>
          <label htmlFor="doc-scope">Scope</label>
          <select id="doc-scope" value={scopeId} disabled={Boolean(created)} onChange={(event) => setScopeId(event.target.value)}>
            <option value="">No scope</option>
            {scopes.filter((scope) => scope.is_active).map((scope) => (
              <option key={scope.id} value={scope.id}>
                {scope.name}
              </option>
            ))}
          </select>
          <label htmlFor="doc-date">Planned submission date</label>
          <input id="doc-date" type="date" value={date} disabled={Boolean(created)} onChange={(event) => setDate(event.target.value)} />
          <label htmlFor="doc-editor">Editor</label>
          <select id="doc-editor" value={editorId} disabled={Boolean(created)} onChange={(event) => setEditorId(event.target.value)}>
            <option value="">The scope&apos;s default Editor</option>
            <PersonOptions people={editors} />
          </select>
          <p className="admin-field-hint">
            The document starts at the first revision of the project&apos;s pattern, in editing, and the Editor is notified.
          </p>
        </div>
        <ErrorLine error={error} />
        <Buttons busy={busy} label={created ? "Save numbers" : "Add document"} onClose={() => (created ? onDone(created) : onClose())} />
      </form>
    </Dialog>
  );
}

type MappingChoice = { checked: boolean; scope_id: string; date: string; editor_id: string; yokogawa: string; purchaser: string };

function FromMappings({
  project,
  scopes,
  editors,
  onClose,
  onDone,
}: {
  project: Project;
  scopes: SimpleEntry[];
  editors: ProjectMember[];
  onClose: () => void;
  onDone: (count: number, failed: string[]) => void;
}) {
  const [mappings, setMappings] = useState<Mapping[] | null>(null);
  const [allTypes, setAllTypes] = useState(!project.customer_type_id);
  const [choices, setChoices] = useState<Record<string, MappingChoice>>({});
  const { busy, error, run } = useSubmit();

  useEffect(() => {
    setMappings(null);
    listMappings({ active: true, customer_type_id: allTypes ? undefined : project.customer_type_id ?? undefined })
      .then(setMappings)
      .catch(() => setMappings([]));
  }, [allTypes, project.customer_type_id]);

  const choice = (mapping: Mapping): MappingChoice =>
    choices[mapping.id] ?? { checked: false, scope_id: mapping.scopes[0]?.id ?? "", date: "", editor_id: "", yokogawa: "", purchaser: "" };
  const set = (mapping: Mapping, change: Partial<MappingChoice>) =>
    setChoices({ ...choices, [mapping.id]: { ...choice(mapping), ...change } });
  const picked = (mappings ?? []).filter((mapping) => choice(mapping).checked);

  return (
    <Dialog title="Add documents from mappings" wide onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!picked.length) return;
          void run(async () => {
            for (const mapping of picked) {
              const value = choice(mapping);
              const problem = numberProblem(value.yokogawa, value.purchaser, mapping.document_name);
              if (problem) throw new ApiError(problem, 422);
            }
            const seen = (pick: (value: MappingChoice) => string) => {
              const values = picked.map((mapping) => pick(choice(mapping)).trim().toLowerCase());
              return values.some((value, index) => values.indexOf(value) !== index);
            };
            if (seen((value) => value.yokogawa)) throw new ApiError("Two of the chosen documents have the same Yokogawa document number.", 422);
            if (seen((value) => value.purchaser)) throw new ApiError("Two of the chosen documents have the same purchaser document number.", 422);
            const created = await createFromMappings(
              project.id,
              picked.map((mapping) => {
                const value = choice(mapping);
                return {
                  mapping_id: mapping.id,
                  scope_id: value.scope_id || null,
                  planned_submission_date: value.date || null,
                  editor_id: value.editor_id || null,
                };
              }),
            );
            // The server answers in the order sent; give each new document its numbers.
            const failed: string[] = [];
            for (const [index, row] of created.entries()) {
              const value = choice(picked[index]);
              try {
                await setNumbers(row.id, { yokogawa_number: value.yokogawa.trim(), purchaser_number: value.purchaser.trim() });
              } catch (failure) {
                failed.push(`${row.name} (${errorText(failure, "refused")})`);
              }
            }
            onDone(created.length, failed);
          }, "The documents could not be added.");
        }}
      >
        <p className="admin-muted">
          Each mapping becomes one document with the mapping&apos;s sections.
          {project.customer_type ? ` Showing mappings for ${project.customer_type}.` : ""}
        </p>
        {project.customer_type_id && (
          <label className="admin-check">
            <input type="checkbox" checked={allTypes} onChange={(event) => setAllTypes(event.target.checked)} />
            Show mappings for every customer type
          </label>
        )}
        {!mappings ? (
          <p className="admin-muted">Loading mappings…</p>
        ) : mappings.length === 0 ? (
          <p className="admin-muted">No active mapping matches.</p>
        ) : (
          <div className="doc-mapping-list">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Mapping</th>
                  <th scope="col">Yokogawa no.</th>
                  <th scope="col">Purchaser no.</th>
                  <th scope="col">Scope</th>
                  <th scope="col">Planned date</th>
                  <th scope="col">Editor</th>
                </tr>
              </thead>
              <tbody>
                {mappings.map((mapping) => {
                  const value = choice(mapping);
                  return (
                    <tr key={mapping.id}>
                      <td>
                        <label className="admin-check">
                          <input
                            type="checkbox"
                            checked={value.checked}
                            onChange={(event) => set(mapping, { checked: event.target.checked })}
                          />
                          {mapping.document_name}
                        </label>
                        <small>
                          {mapping.customer_type} · {mapping.item_count} sections
                        </small>
                      </td>
                      <td>
                        <input
                          aria-label={`Yokogawa number for ${mapping.document_name}`}
                          value={value.yokogawa}
                          maxLength={100}
                          disabled={!value.checked}
                          required={value.checked}
                          onChange={(event) => set(mapping, { yokogawa: event.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Purchaser number for ${mapping.document_name}`}
                          value={value.purchaser}
                          maxLength={100}
                          disabled={!value.checked}
                          required={value.checked}
                          onChange={(event) => set(mapping, { purchaser: event.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={`Scope for ${mapping.document_name}`}
                          value={value.scope_id}
                          disabled={!value.checked}
                          onChange={(event) => set(mapping, { scope_id: event.target.value })}
                        >
                          <option value="">No scope</option>
                          {scopes.filter((scope) => scope.is_active).map((scope) => (
                            <option key={scope.id} value={scope.id}>
                              {scope.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="date"
                          aria-label={`Planned date for ${mapping.document_name}`}
                          value={value.date}
                          disabled={!value.checked}
                          onChange={(event) => set(mapping, { date: event.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={`Editor for ${mapping.document_name}`}
                          value={value.editor_id}
                          disabled={!value.checked}
                          onChange={(event) => set(mapping, { editor_id: event.target.value })}
                        >
                          <option value="">Scope default</option>
                          <PersonOptions people={editors} />
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <ErrorLine error={error} />
        <Buttons
          busy={busy}
          label={picked.length ? `Add ${picked.length} ${picked.length === 1 ? "document" : "documents"}` : "Add documents"}
          onClose={onClose}
        />
      </form>
    </Dialog>
  );
}

function ImportDocuments({
  projectId,
  onClose,
  onDone,
}: {
  projectId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useSubmit();
  return (
    <Dialog title="Import documents from Excel" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!file) return;
          void run(async () => {
            const value = await importDocuments(projectId, file);
            if (value.errors.length === 0) {
              onDone(`${value.created} ${value.created === 1 ? "document was" : "documents were"} imported.`);
              return;
            }
            setResult(value);
          }, "The file could not be imported.");
        }}
      >
        <div className="admin-form">
          <label htmlFor="doc-import">Excel file (.xlsx)</label>
          <input
            id="doc-import"
            ref={input}
            type="file"
            accept=".xlsx"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            required
          />
          <p className="admin-field-hint">
            Columns: Name, Scope, Planned Submission Date (YYYY-MM-DD). Scope must match a scope name.
          </p>
        </div>
        {result && (
          <div className="admin-notice" role="status">
            <strong>
              {result.created} imported, {result.errors.length} {result.errors.length === 1 ? "row" : "rows"} skipped:
            </strong>
            <ul className="loc-import-errors">
              {result.errors.map((row) => (
                <li key={row.row}>
                  Row {row.row}: {row.error}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ErrorLine error={error} />
        {result ? (
          <div>
            <button
              type="button"
              className="admin-primary"
              onClick={() => onDone(`${result.created} documents were imported; ${result.errors.length} rows were skipped.`)}
            >
              Done
            </button>
          </div>
        ) : (
          <Buttons busy={busy} label="Import" onClose={onClose} />
        )}
      </form>
    </Dialog>
  );
}

function PlannedDates({
  projectId,
  documentIds,
  onClose,
  onDone,
}: {
  projectId: string;
  documentIds: string[];
  onClose: () => void;
  onDone: (count: number) => void;
}) {
  const [date, setDate] = useState("");
  const { busy, error, run } = useSubmit();
  return (
    <Dialog title={`Planned submission date for ${documentIds.length} documents`} onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(async () => {
            onDone((await setPlannedDates(projectId, documentIds, date || null)).updated);
          }, "The dates could not be set.");
        }}
      >
        <div className="admin-form">
          <label htmlFor="bulk-date">Planned submission date</label>
          <input id="bulk-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} autoFocus />
          <p className="admin-field-hint">Leave it empty to clear the date.</p>
        </div>
        <ErrorLine error={error} />
        <Buttons busy={busy} label="Set date" onClose={onClose} />
      </form>
    </Dialog>
  );
}

function EditorByScope({
  projectId,
  scopes,
  editors,
  onClose,
  onDone,
}: {
  projectId: string;
  scopes: SimpleEntry[];
  editors: ProjectMember[];
  onClose: () => void;
  onDone: (count: number) => void;
}) {
  const [scopeId, setScopeId] = useState("");
  const [editorId, setEditorId] = useState("");
  const { busy, error, run } = useSubmit();
  return (
    <Dialog title="Assign an Editor by scope" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(async () => {
            onDone((await assignEditorByScope(projectId, scopeId, editorId)).updated);
          }, "The Editor could not be assigned.");
        }}
      >
        <div className="admin-form">
          <label htmlFor="scope-editor-scope">Scope</label>
          <select id="scope-editor-scope" value={scopeId} onChange={(event) => setScopeId(event.target.value)} required>
            <option value="" disabled>
              Choose a scope
            </option>
            {scopes.filter((scope) => scope.is_active).map((scope) => (
              <option key={scope.id} value={scope.id}>
                {scope.name}
              </option>
            ))}
          </select>
          <label htmlFor="scope-editor-person">Editor</label>
          <select id="scope-editor-person" value={editorId} onChange={(event) => setEditorId(event.target.value)} required>
            <option value="" disabled>
              Choose an Editor
            </option>
            <PersonOptions people={editors} />
          </select>
          <p className="admin-field-hint">
            Every unfinished document in the scope gets this Editor. Documents in editing move to them now.
          </p>
        </div>
        <ErrorLine error={error} />
        <Buttons busy={busy} label="Assign" onClose={onClose} />
      </form>
    </Dialog>
  );
}

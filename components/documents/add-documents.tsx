"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { errorText, type ImportResult } from "../../lib/api/client";
import {
  createDocument,
  createFromMappings,
  createFromMerge,
  importDocuments,
  uploadDocument,
} from "../../lib/api/documents";
import { listMappings, type Mapping } from "../../lib/api/mappings";
import type { SimpleEntry } from "../../lib/api/master-data";
import type { Project } from "../../lib/api/projects";
import type { ProjectMember } from "../../lib/api/team";
import { listMerges, type Merge } from "../../lib/api/template-merges";
import { useAuth } from "../../lib/auth/session";
import { sourceText } from "../library/merge-parts";
import { Dialog } from "./doc-ui";

type Method = "upload" | "merge" | "mapping" | "excel" | "empty";

const methods: { key: Method; label: string; text: string }[] = [
  { key: "upload", label: "Upload Word files", text: "Each file becomes a document of its own." },
  { key: "merge", label: "Merged file", text: "A file saved in Document merge." },
  { key: "mapping", label: "From a mapping", text: "Built from the Admin's template sections." },
  { key: "excel", label: "List from Excel", text: "Many document names at once." },
  { key: "empty", label: "Empty document", text: "The Editor writes it from the start." },
];

type Common = {
  project: Project;
  scopes: SimpleEntry[];
  editors: ProjectMember[];
  onClose: () => void;
  onDone: (message: string) => void;
  /** Something was added, but the window stays open. */
  onAdded: () => void;
};

type Plan = { name: string; yokogawa: string; purchaser: string; scope_id: string; date: string; editor_id: string };
const numbersBody = (plan: Pick<Plan, "yokogawa" | "purchaser">) => ({
  yokogawa_number: plan.yokogawa.trim() || null,
  purchaser_number: plan.purchaser.trim() || null,
});
const planBody = (plan: Plan) => ({
  name: plan.name.trim(),
  ...numbersBody(plan),
  scope_id: plan.scope_id || null,
  planned_submission_date: plan.date || null,
  editor_id: plan.editor_id || null,
});

const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;
const withoutType = (name: string) => name.replace(/\.docx$/i, "").replace(/_+/g, " ").trim().slice(0, 300);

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
  return { busy, error, setError, run };
}

function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p className="delete-error" role="alert">
      {error}
    </p>
  ) : null;
}

function Buttons({
  busy,
  busyLabel = "Adding…",
  label,
  disabled,
  onClose,
}: {
  busy: boolean;
  busyLabel?: string;
  label: string;
  disabled?: boolean;
  onClose: () => void;
}) {
  return (
    <div>
      <button className="secondary" type="button" disabled={busy} onClick={onClose}>
        Cancel
      </button>
      <button className="admin-primary" disabled={busy || disabled}>
        {busy ? busyLabel : label}
      </button>
    </div>
  );
}

const ScopeOptions = ({ scopes }: { scopes: SimpleEntry[] }) => (
  <>
    <option value="">No scope</option>
    {scopes
      .filter((scope) => scope.is_active)
      .map((scope) => (
        <option key={scope.id} value={scope.id}>
          {scope.name}
        </option>
      ))}
  </>
);
const EditorOptions = ({ editors }: { editors: ProjectMember[] }) => (
  <>
    <option value="">Nobody yet</option>
    {editors.map((person) => (
      <option key={person.user_id} value={person.user_id}>
        {person.name}
      </option>
    ))}
  </>
);

/** A project with one Editor has nothing to choose. */
const usualEditor = (editors: ProjectMember[]) => {
  const own = editors.filter((person) => person.workflow_role === "editor");
  return own.length === 1 ? own[0].user_id : "";
};

const newPlan = (editors: ProjectMember[], name = ""): Plan => ({ name, yokogawa: "", purchaser: "", scope_id: "", date: "", editor_id: usualEditor(editors) });

/** Name, numbers, scope, planned date and Editor of one new document. The numbers may follow later. */
function PlanFields({ plan, set, scopes, editors }: { plan: Plan; set: (change: Partial<Plan>) => void } & Pick<Common, "scopes" | "editors">) {
  return (
    <div className="add-plan">
      <label className="add-plan-name">
        <span className="field-required">Document name</span>
        <input value={plan.name} onChange={(event) => set({ name: event.target.value })} maxLength={300} required />
      </label>
      <label>
        Yokogawa document number
        <input value={plan.yokogawa} onChange={(event) => set({ yokogawa: event.target.value })} maxLength={100} placeholder="Can follow later" />
      </label>
      <label>
        Purchaser document number
        <input value={plan.purchaser} onChange={(event) => set({ purchaser: event.target.value })} maxLength={100} placeholder="Can follow later" />
      </label>
      <label>
        Scope
        <select value={plan.scope_id} onChange={(event) => set({ scope_id: event.target.value })}>
          <ScopeOptions scopes={scopes} />
        </select>
      </label>
      <label>
        Planned date
        <input type="date" value={plan.date} onChange={(event) => set({ date: event.target.value })} />
      </label>
      <label>
        Editor
        <select value={plan.editor_id} onChange={(event) => set({ editor_id: event.target.value })}>
          <EditorOptions editors={editors} />
        </select>
      </label>
    </div>
  );
}

/** Adds documents to the project in every way FRS 3.6 names, and from the team's own Word files. */
export function AddDocuments(props: Common) {
  const { can } = useAuth();
  const [method, setMethod] = useState<Method>("upload");
  const Form = { upload: UploadFiles, merge: MergedFile, mapping: FromMappings, excel: FromExcel, empty: EmptyDocument }[method];
  return (
    <Dialog title="Add documents" wide onClose={props.onClose}>
      <div className="add-methods" role="radiogroup" aria-label="How to add">
        {methods.filter((item) => item.key !== "merge" || can("templates", "view")).map((item) => (
          <label key={item.key} className={method === item.key ? "is-chosen" : undefined}>
            <input type="radio" name="add-method" checked={method === item.key} onChange={() => setMethod(item.key)} />
            <strong>{item.label}</strong>
            <small>{item.text}</small>
          </label>
        ))}
      </div>
      <Form key={method} {...props} />
    </Dialog>
  );
}

/** Chosen or dropped Word files. Anything else is named and left out. */
function WordDrop({ label, onFiles, disabled }: { label: string; onFiles: (files: File[]) => void; disabled?: boolean }) {
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const take = (list: FileList | null) => {
    const files = [...(list ?? [])];
    const word = files.filter((file) => /\.docx$/i.test(file.name));
    const other = files.filter((file) => !word.includes(file)).map((file) => file.name);
    setRefused(other.length ? `Not a Word file (.docx): ${other.join(", ")}` : "");
    if (word.length) onFiles(word);
  };
  return (
    <>
      <div
        className={`add-drop${over ? " is-over" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!disabled) take(event.dataTransfer.files);
        }}
      >
        <span>Drop Word files here, or</span>
        <button type="button" className="secondary" disabled={disabled} onClick={() => input.current?.click()}>
          Choose files
        </button>
        <input
          ref={input}
          type="file"
          accept=".docx"
          multiple
          hidden
          aria-label={label}
          onChange={(event) => {
            take(event.target.files);
            event.target.value = "";
          }}
        />
      </div>
      {refused && (
        <p className="delete-error" role="alert">
          {refused}
        </p>
      )}
    </>
  );
}

type UploadRow = Plan & { key: number; file: File; state: "ready" | "sending" | "done"; error: string };

function UploadFiles({ project, scopes, editors, onClose, onDone, onAdded }: Common) {
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [busy, setBusy] = useState(false);
  const next = useRef(0);
  const change = (key: number, patch: Partial<UploadRow>) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const waiting = rows.filter((row) => row.state !== "done");
  const added = rows.length - waiting.length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    let failed = 0;
    // One at a time: a long document keeps the server busy for some seconds.
    for (const row of waiting) {
      change(row.key, { state: "sending", error: "" });
      try {
        await uploadDocument(project.id, row.file, planBody(row));
        change(row.key, { state: "done" });
      } catch (failure) {
        failed += 1;
        change(row.key, { state: "ready", error: errorText(failure, "This file could not be added.") });
      }
    }
    setBusy(false);
    if (failed) onAdded();
    else onDone(`${many(rows.length, "document was", "documents were")} added.`);
  }

  return (
    <form onSubmit={submit}>
      <p className="admin-muted">Every heading in the file becomes a section that can be edited on its own.</p>
      <WordDrop
        label="Word files"
        disabled={busy}
        onFiles={(files) =>
          setRows((list) => [
            ...list,
            ...files.map((file) => ({
              key: ++next.current,
              file,
              ...newPlan(editors, withoutType(file.name)),
              state: "ready" as const,
              error: "",
            })),
          ])
        }
      />
      {rows.length > 0 && (
        <ul className="add-files" aria-label="Files to add">
          {rows.map((row) => (
            <li key={row.key} className={row.state === "done" ? "is-done" : undefined}>
              <div className="add-file-head">
                <span>{row.file.name}</span>
                {row.state === "done" ? (
                  <em>Added</em>
                ) : row.state === "sending" ? (
                  <em role="status">Adding…</em>
                ) : (
                  <button type="button" className="cm-link" disabled={busy} onClick={() => setRows((list) => list.filter((item) => item.key !== row.key))}>
                    Remove
                  </button>
                )}
              </div>
              {row.state !== "done" && (
                <fieldset disabled={busy}>
                  <PlanFields plan={row} set={(patch) => change(row.key, patch)} scopes={scopes} editors={editors} />
                </fieldset>
              )}
              <ErrorLine error={row.error} />
            </li>
          ))}
        </ul>
      )}
      <Buttons
        busy={busy}
        disabled={!waiting.length}
        label={waiting.length ? `Add ${many(waiting.length, "document")}` : "Add documents"}
        onClose={added ? () => onDone(`${many(added, "document was", "documents were")} added.`) : onClose}
      />
    </form>
  );
}

function MergedFile({ project, scopes, editors, onClose, onDone }: Common) {
  const [merges, setMerges] = useState<Merge[] | null>(null);
  const [drafts, setDrafts] = useState(0);
  const [chosen, setChosen] = useState("");
  const [plan, setPlan] = useState<Plan>(() => newPlan(editors));
  const { busy, error, setError, run } = useSubmit();

  useEffect(() => {
    let cancelled = false;
    listMerges()
      .then((rows) => {
        if (cancelled) return;
        setMerges(rows.filter((row) => row.status === "saved" && row.result?.is_active));
        setDrafts(rows.filter((row) => row.status === "draft").length);
      })
      .catch((failure) => {
        if (cancelled) return;
        setMerges([]);
        setError(errorText(failure, "The merged files could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [setError]);

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void run(async () => {
          const row = await createFromMerge(project.id, { ...planBody(plan), merge_id: chosen });
          onDone(`${row.name} was added${row.editor ? ` and given to ${row.editor}` : ""}.`);
        }, "The document could not be added.");
      }}
    >
      {!merges ? (
        <p className="admin-muted">Loading merged files…</p>
      ) : merges.length === 0 ? (
        !error && (
          <p className="admin-muted">
            There is no saved merged file yet. An Admin makes them under <a href="/admin/merges">Document merge</a>.
          </p>
        )
      ) : (
        <>
          <p className="admin-muted">Choose a merged file. It becomes a document of this project; the merged file itself stays as it is.</p>
          <ul className="add-merged" aria-label="Merged files">
            {merges.map((merge) => (
              <li key={merge.id} className={merge.id === chosen ? "is-chosen" : undefined}>
                <label>
                  <input
                    type="radio"
                    name="merged-file"
                    checked={merge.id === chosen}
                    disabled={busy}
                    onChange={() => {
                      // The name follows the file until someone types their own.
                      const before = merges.find((item) => item.id === chosen)?.result?.template ?? "";
                      if (!plan.name || plan.name === before) setPlan({ ...plan, name: merge.result!.template });
                      setChosen(merge.id);
                    }}
                  />
                  <span>
                    <strong>{merge.result!.template}</strong>
                    <small>Merged from {merge.sources.map(sourceText).join(" and ")}</small>
                  </span>
                </label>
                <a href={`/admin/merges/${merge.id}`} target="_blank" rel="noreferrer" aria-label={`View ${merge.result!.template} in a new tab`}>
                  View
                </a>
              </li>
            ))}
          </ul>
          {chosen && <PlanFields plan={plan} set={(change) => setPlan({ ...plan, ...change })} scopes={scopes} editors={editors} />}
        </>
      )}
      {drafts > 0 && (
        <p className="admin-muted">
          {drafts === 1 ? "1 merge is still a draft. It appears" : `${drafts} merges are still drafts. They appear`} here once saved in <a href="/admin/merges">Document merge</a>.
        </p>
      )}
      <ErrorLine error={error} />
      <Buttons busy={busy} disabled={!chosen} label="Add document" onClose={onClose} />
    </form>
  );
}

type MappingChoice = Omit<Plan, "name"> & { checked: boolean };

function FromMappings({ project, scopes, editors, onClose, onDone }: Common) {
  const [mappings, setMappings] = useState<Mapping[] | null>(null);
  const [allTypes, setAllTypes] = useState(!project.customer_type_id);
  const [choices, setChoices] = useState<Record<string, MappingChoice>>({});
  const { busy, error, run } = useSubmit();

  useEffect(() => {
    let cancelled = false;
    setMappings(null);
    listMappings({ active: true, customer_type_id: allTypes ? undefined : (project.customer_type_id ?? undefined) })
      .then((rows) => !cancelled && setMappings(rows))
      .catch(() => !cancelled && setMappings([]));
    return () => {
      cancelled = true;
    };
  }, [allTypes, project.customer_type_id]);

  const choice = (mapping: Mapping): MappingChoice =>
    choices[mapping.id] ?? { ...newPlan(editors), checked: false, scope_id: mapping.scopes[0]?.id ?? "" };
  const set = (mapping: Mapping, change: Partial<MappingChoice>) => setChoices({ ...choices, [mapping.id]: { ...choice(mapping), ...change } });
  const picked = (mappings ?? []).filter((mapping) => choice(mapping).checked);

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void run(async () => {
          const created = await createFromMappings(
            project.id,
            picked.map((mapping) => {
              const value = choice(mapping);
              return {
                mapping_id: mapping.id,
                ...numbersBody(value),
                scope_id: value.scope_id || null,
                planned_submission_date: value.date || null,
                editor_id: value.editor_id || null,
              };
            }),
          );
          onDone(`${many(created.length, "document was", "documents were")} added from mappings.`);
        }, "The documents could not be added.");
      }}
    >
      <p className="admin-muted">
        Each mapping becomes one document with the mapping&apos;s sections.
        {project.customer_type && !allTypes ? ` These are the mappings for ${project.customer_type}.` : ""}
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
        <p className="admin-muted">There is no mapping in use for this customer type. An Admin makes them under Mappings.</p>
      ) : (
        <div className="doc-mapping-list">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Mapping</th>
                <th scope="col">Document numbers</th>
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
                        <input type="checkbox" checked={value.checked} onChange={(event) => set(mapping, { checked: event.target.checked })} />
                        {mapping.document_name}
                      </label>
                      <small>
                        {mapping.customer_type} · {many(mapping.item_count, "section")}
                      </small>
                    </td>
                    <td className="doc-mapping-numbers">
                      <input aria-label={`Yokogawa document number for ${mapping.document_name}`} placeholder="Yokogawa" maxLength={100} value={value.yokogawa} disabled={!value.checked} onChange={(event) => set(mapping, { yokogawa: event.target.value })} />
                      <input aria-label={`Purchaser document number for ${mapping.document_name}`} placeholder="Purchaser" maxLength={100} value={value.purchaser} disabled={!value.checked} onChange={(event) => set(mapping, { purchaser: event.target.value })} />
                    </td>
                    <td>
                      <select aria-label={`Scope for ${mapping.document_name}`} value={value.scope_id} disabled={!value.checked} onChange={(event) => set(mapping, { scope_id: event.target.value })}>
                        <ScopeOptions scopes={scopes} />
                      </select>
                    </td>
                    <td>
                      <input type="date" aria-label={`Planned date for ${mapping.document_name}`} value={value.date} disabled={!value.checked} onChange={(event) => set(mapping, { date: event.target.value })} />
                    </td>
                    <td>
                      <select aria-label={`Editor for ${mapping.document_name}`} value={value.editor_id} disabled={!value.checked} onChange={(event) => set(mapping, { editor_id: event.target.value })}>
                        <EditorOptions editors={editors} />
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
      <Buttons busy={busy} disabled={!picked.length} label={picked.length ? `Add ${many(picked.length, "document")}` : "Add documents"} onClose={onClose} />
    </form>
  );
}

function FromExcel({ project, onClose, onDone, onAdded }: Common) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const { busy, error, run } = useSubmit();
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!file) return;
        void run(async () => {
          const value = await importDocuments(project.id, file);
          if (value.errors.length === 0) return onDone(`${many(value.created, "document was", "documents were")} added from Excel.`);
          setResult(value);
          if (value.created) onAdded();
        }, "The file could not be imported.");
      }}
    >
      <div className="admin-form">
        <label htmlFor="doc-import">Excel file (.xlsx)</label>
        <input id="doc-import" type="file" accept=".xlsx" onChange={(event) => setFile(event.target.files?.[0] ?? null)} required />
        <p className="admin-field-hint">
          Columns: Name, Scope, Planned Submission Date (YYYY-MM-DD), Yokogawa Document Number, Purchaser Document Number. Only the name is needed. The scope must be
          one from Master data. The documents start empty.
        </p>
      </div>
      {result && (
        <div className="admin-notice" role="status">
          <strong>
            {result.created} added, {many(result.errors.length, "row")} skipped:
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
          <button type="button" className="admin-primary" onClick={() => onDone(`${many(result.created, "document was", "documents were")} added; ${many(result.errors.length, "row was", "rows were")} skipped.`)}>
            Done
          </button>
        </div>
      ) : (
        <Buttons busy={busy} busyLabel="Importing…" label="Import" onClose={onClose} />
      )}
    </form>
  );
}

function EmptyDocument({ project, scopes, editors, onClose, onDone }: Common) {
  const [plan, setPlan] = useState<Plan>(() => newPlan(editors));
  const { busy, error, run } = useSubmit();
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void run(async () => {
          const row = await createDocument(project.id, planBody(plan));
          onDone(`${row.name} was added${row.editor ? ` and given to ${row.editor}` : ""}.`);
        }, "The document could not be added.");
      }}
    >
      <PlanFields plan={plan} set={(change) => setPlan({ ...plan, ...change })} scopes={scopes} editors={editors} />
      <ErrorLine error={error} />
      <Buttons busy={busy} label="Add document" onClose={onClose} />
    </form>
  );
}

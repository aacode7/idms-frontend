"use client";

import { FormEvent, useEffect, useState } from "react";
import { errorText } from "../../lib/api/client";
import { listDirectory } from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import type { DirectoryUser } from "../../types/auth";
import { listCoverSheets, type CoverSheet } from "../../lib/api/cover-sheets";
import {
  listCompanies,
  listCustomerTypes,
  listLocations,
  listRevisionPatterns,
  type Company,
  type RevisionPattern,
  type SimpleEntry,
} from "../../lib/api/master-data";
import {
  createProject,
  projectInput,
  updateProject,
  type CoverSheetMode,
  type Project,
  type ProjectInput,
} from "../../lib/api/projects";
import { EmptyList } from "../empty-list";

type Lists = {
  customerTypes: SimpleEntry[];
  locations: SimpleEntry[];
  companies: Company[];
  patterns: RevisionPattern[];
  covers: CoverSheet[];
  /** Active people whose main role is a Project Manager role. */
  managers: DirectoryUser[];
};

const blank: ProjectInput = {
  name: "",
  project_number: "",
  customer_name: "",
  customer_type_id: null,
  revision_pattern_id: "",
  end_user_name: "",
  end_user_location_id: null,
  company_id: "",
  po_number: "",
  remarks: null,
  cover_sheet_mode: "generic",
  cover_sheet_id: null,
  section_replacement: true,
  placeholder_replacement: true,
};

const requiredText: [keyof ProjectInput, string][] = [
  ["name", "Project name"],
  ["project_number", "Project number"],
  ["po_number", "PO number"],
  ["customer_name", "Customer name"],
  ["end_user_name", "End user name"],
];

/** What each choice means, in the words of the person filling in the form. */
const coverTexts: Record<CoverSheetMode, [string, string]> = {
  generic: ["Generic cover sheet", "The standard first page."],
  project: ["Own cover sheet", "A first page made for this project."],
  skip: ["No cover sheet", "The document starts with its first section."],
};
const optionTexts: ["section_replacement" | "placeholder_replacement", string, string][] = [
  ["section_replacement", "Replace sections", "Sections you upload on the project page take the place of those with the same title."],
  ["placeholder_replacement", "Fill in placeholders", "Words such as {{Project Name}} become this project's details."],
];

/** Inactive entries stay choosable only when the project already uses them. */
const usable = <T extends { id: string; is_active: boolean }>(
  rows: T[],
  current: string | null,
) => rows.filter((row) => row.is_active || row.id === current);

/** Create or edit a project with every FRS 3.5 field. */
export function ProjectForm({
  project,
  onCancel,
  onSaved,
}: {
  project: Project | null;
  onCancel: () => void;
  onSaved: (project: Project) => void;
}) {
  const [draft, setDraft] = useState<ProjectInput>(
    project ? projectInput(project) : blank,
  );
  const { user, can } = useAuth();
  const creatorIsManager = user?.workflow_role === "project_manager";
  const [managerIds, setManagerIds] = useState<string[]>([]);
  const [lists, setLists] = useState<Lists | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      listCustomerTypes(),
      listLocations(),
      listCompanies(),
      listRevisionPatterns(),
      // Cover sheets are only listed for roles that may see them; others
      // keep the generic cover sheet or none.
      listCoverSheets({ kind: "project" }).catch(() => [] as CoverSheet[]),
      project ? Promise.resolve([] as DirectoryUser[]) : listDirectory().catch(() => [] as DirectoryUser[]),
    ])
      .then(([customerTypes, locations, companies, patterns, covers, people]) => {
        const managers = people.filter((person) => person.workflow_role === "project_manager");
        setLists({ customerTypes, locations, companies, patterns, covers, managers });
        if (!project) {
          setDraft((current) => ({
            ...current,
            revision_pattern_id:
              current.revision_pattern_id ||
              patterns.find((row) => row.is_active)?.id ||
              "",
          }));
        }
      })
      .catch((failure) =>
        setLoadError(errorText(failure, "The lists for this form could not be loaded.")),
      );
  }, [project]);

  const set = (change: Partial<ProjectInput>) =>
    setDraft((current) => ({ ...current, ...change }));
  const text = (key: keyof ProjectInput) => ({
    value: (draft[key] as string | null) ?? "",
    onChange: (event: { target: { value: string } }) =>
      set({ [key]: event.target.value } as Partial<ProjectInput>),
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    const blankField = requiredText.find(([key]) => !String(draft[key] ?? "").trim());
    if (blankField) {
      setError(`${blankField[1]} cannot be blank.`);
      return;
    }
    if (!project && !creatorIsManager && managerIds.length === 0) {
      setError("Choose at least one Project Manager for the project.");
      return;
    }
    setSaving(true);
    setError("");
    const body: ProjectInput = {
      ...draft,
      ...(project ? {} : { project_manager_ids: managerIds }),
      remarks: draft.remarks?.trim() ? draft.remarks.trim() : null,
      cover_sheet_id:
        draft.cover_sheet_mode === "project" ? draft.cover_sheet_id : null,
    };
    try {
      onSaved(project ? await updateProject(project.id, body) : await createProject(body));
    } catch (failure) {
      setError(errorText(failure, "The project could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  const patterns = lists ? usable(lists.patterns, project?.revision_pattern_id ?? null) : [];
  const companies = lists ? usable(lists.companies, project?.company_id ?? null) : [];
  // The location comes with the affiliate; it is kept in Master data.
  const affiliate = companies.find((row) => row.id === draft.company_id);
  const affiliateLocation = affiliate
    ? lists?.locations.find((row) => row.id === affiliate.location_id)?.name ?? "Not set in Master data"
    : "";
  const canAddLists = can("master_data", "create");
  const covers = lists ? usable(lists.covers, project?.cover_sheet_id ?? null) : [];

  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className="delete-dialog admin-dialog project-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-form-title"
        onSubmit={save}
      >
        <h2 id="project-form-title">
          {project ? `Edit ${project.name}` : "New project"}
        </h2>
        {loadError && (
          <p className="delete-error" role="alert">
            {loadError}
          </p>
        )}
        {!lists && !loadError && <p className="admin-muted">Loading…</p>}
        {lists && (
          <div className="project-body">
            <p className="project-required-note">Fields marked * are required.</p>
            <fieldset className="project-fields">
              <legend>Project</legend>
              <label>
                <span className="field-required">Project name</span>
                <input {...text("name")} maxLength={300} required autoFocus />
              </label>
              <label>
                <span className="field-required">Project number</span>
                <input {...text("project_number")} maxLength={100} required />
              </label>
              <label>
                <span className="field-required">PO number</span>
                <input {...text("po_number")} maxLength={100} required />
              </label>
              <label>
                <span className="field-required">Revision pattern</span>
                <select
                  value={draft.revision_pattern_id}
                  onChange={(event) => set({ revision_pattern_id: event.target.value })}
                  required
                >
                  <option value="" disabled>
                    Choose a pattern
                  </option>
                  {patterns.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} ({row.labels.slice(0, 4).map((item) => item.label).join(", ")}
                      {row.labels.length > 4 ? ", …" : ""})
                    </option>
                  ))}
                </select>
                {project && (
                  <small>It cannot change once the project has documents.</small>
                )}
                {patterns.length === 0 && (
                  <EmptyList what="revision pattern" href="/master-data/revision-patterns" canAdd={canAddLists} />
                )}
              </label>
            </fieldset>

            {!project && (
              <fieldset className="project-fields">
                <legend>
                  <span className={creatorIsManager ? undefined : "field-required"}>Project Manager</span>
                </legend>
                <div className="project-wide pm-picker" role="group" aria-label="Project Managers">
                  {creatorIsManager && (
                    <p className="admin-muted">
                      You will be this project&apos;s Project Manager. You can add others too.
                    </p>
                  )}
                  {lists.managers.filter((person) => person.id !== user?.id).length === 0 ? (
                    <p className="admin-muted">
                      {creatorIsManager
                        ? "No other active Project Managers."
                        : "No active user has a Project Manager role. Give someone that role on the Users page first."}
                    </p>
                  ) : (
                    lists.managers
                      .filter((person) => person.id !== user?.id)
                      .map((person) => (
                        <label key={person.id} className="admin-check">
                          <input
                            type="checkbox"
                            checked={managerIds.includes(person.id)}
                            onChange={(event) =>
                              setManagerIds((current) =>
                                event.target.checked
                                  ? [...current, person.id]
                                  : current.filter((id) => id !== person.id),
                              )
                            }
                          />
                          {person.name} <span className="admin-muted">{person.email}</span>
                        </label>
                      ))
                  )}
                </div>
              </fieldset>
            )}

            <fieldset className="project-fields">
              <legend>Customer</legend>
              <label>
                <span className="field-required">Customer name</span>
                <input {...text("customer_name")} maxLength={300} required />
              </label>
              <label>
                Customer type
                <select
                  value={draft.customer_type_id ?? ""}
                  onChange={(event) => set({ customer_type_id: event.target.value || null })}
                >
                  <option value="">Not set</option>
                  {usable(lists.customerTypes, project?.customer_type_id ?? null).map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="field-required">End user name</span>
                <input {...text("end_user_name")} maxLength={300} required />
              </label>
              <label>
                End user location
                <select
                  value={draft.end_user_location_id ?? ""}
                  onChange={(event) => set({ end_user_location_id: event.target.value || null })}
                >
                  <option value="">Not set</option>
                  {usable(lists.locations, project?.end_user_location_id ?? null).map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
            </fieldset>

            <fieldset className="project-fields">
              <legend>Yokogawa</legend>
              <label>
                <span className="field-required">Yokogawa affiliate</span>
                <select
                  value={draft.company_id}
                  onChange={(event) => set({ company_id: event.target.value })}
                  required
                >
                  <option value="" disabled>
                    Choose an affiliate
                  </option>
                  {companies.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.affiliate} ({row.code})
                    </option>
                  ))}
                </select>
                {companies.length === 0 && (
                  <EmptyList what="Yokogawa affiliate" href="/master-data/companies" canAdd={canAddLists} />
                )}
              </label>
              <label>
                Affiliate location
                <input value={affiliateLocation} placeholder="Filled in from the affiliate" readOnly tabIndex={-1} />
              </label>
              <label className="project-wide">
                Remarks
                <textarea {...text("remarks")} rows={2} maxLength={2000} />
              </label>
            </fieldset>

            <fieldset className="project-fields">
              <legend>Output</legend>
              <div className="project-wide">
                <p className="project-group" id="cover-choice">Cover sheet</p>
                <div className="project-covers" role="radiogroup" aria-labelledby="cover-choice">
                  {(Object.keys(coverTexts) as CoverSheetMode[]).map((mode) => {
                    const none = mode === "project" && covers.length === 0;
                    return (
                      <label key={mode} className={draft.cover_sheet_mode === mode ? "is-chosen" : none ? "is-off" : undefined}>
                        <input
                          type="radio"
                          name="cover-sheet-mode"
                          value={mode}
                          checked={draft.cover_sheet_mode === mode}
                          disabled={none}
                          onChange={() =>
                            set({
                              cover_sheet_mode: mode,
                              cover_sheet_id:
                                mode === "project" ? draft.cover_sheet_id ?? covers[0]?.id ?? null : null,
                            })
                          }
                        />
                        <span>
                          <strong>{coverTexts[mode][0]}</strong>
                          <small>{none ? "None uploaded yet. Add one on the Cover sheets page." : coverTexts[mode][1]}</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              {draft.cover_sheet_mode === "project" && (
                <label className="project-wide">
                  Which cover sheet
                  <select
                    value={draft.cover_sheet_id ?? ""}
                    onChange={(event) => set({ cover_sheet_id: event.target.value || null })}
                    required
                  >
                    {covers.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="project-wide project-options">
                <p className="project-group">In the final document</p>
                {optionTexts.map(([key, label, hint]) => (
                  <div key={key}>
                    <label className="admin-check">
                      <input
                        type="checkbox"
                        checked={draft[key]}
                        aria-describedby={`${key}-hint`}
                        onChange={(event) => set({ [key]: event.target.checked } as Partial<ProjectInput>)}
                      />
                      {label}
                    </label>
                    <small id={`${key}-hint`}>{hint}</small>
                  </div>
                ))}
              </div>
            </fieldset>
          </div>
        )}
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <button className="admin-primary" disabled={saving || !lists}>
            {saving ? "Saving…" : project ? "Save project" : "Create project"}
          </button>
        </div>
      </form>
    </div>
  );
}

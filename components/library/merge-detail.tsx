"use client";

import { FormEvent, useEffect, useState } from "react";
import { errorText } from "../../lib/api/client";
import { buildMerge, getMerge, previewMerge, saveMerge, type MergeDetail } from "../../lib/api/template-merges";
import { templateSources, type TemplateSource } from "../../lib/api/templates";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { dayText } from "../documents/doc-ui";
import { OfficeViewer } from "../office/office-viewer";
import { coverPages, MergeSteps, placeText, SourceTag, sourceText } from "./merge-parts";
import { today } from "./template-detail";

/** Step 3 of a merge (check and save), and its page in the history afterwards. */
export function MergeDetailPage({ mergeId }: { mergeId: string }) {
  const { mode, can } = useAuth();
  const canMerge = can("templates", "create");
  const [merge, setMerge] = useState<MergeDetail | null>(null);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [justSaved, setJustSaved] = useState(false);
  const [form, setForm] = useState({ source: "GES" as TemplateSource, name: "", version_label: "1.0", effective_date: today(), change_note: "" });
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState<"" | "saving" | "building">("");
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (mode === "checking") return;
    getMerge(mergeId)
      .then((found) => {
        setMerge(found);
        setForm((current) => ({
          ...current,
          source: found.sources[0].source,
          change_note: `Merged from ${found.sources.map(sourceText).join(" and ")}.`,
        }));
      })
      .catch((failure) => setError(errorText(failure, "The merge could not be loaded.")));
  }, [mode, mergeId]);

  async function rebuild() {
    setBusy("building");
    setError("");
    try {
      await buildMerge(mergeId);
      setMerge(await getMerge(mergeId));
    } catch (failure) {
      setError(errorText(failure, "The merged document could not be made."));
    } finally {
      setBusy("");
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy("saving");
    setFormError("");
    try {
      const { warnings: found, ...saved } = await saveMerge(mergeId, {
        ...form,
        is_active: true,
        change_note: form.change_note.trim() || null,
      });
      setMerge(saved);
      setWarnings(found);
      setJustSaved(true);
      window.scrollTo(0, 0);
    } catch (failure) {
      setFormError(errorText(failure, "The new template could not be saved. Reload the page to see whether it was."));
    } finally {
      setBusy("");
    }
  }

  const draft = merge?.status === "draft";
  const canPreview = merge?.is_built && (draft || merge.result);

  return (
    <PageFrame
      wide
      back={{ href: "/admin/merges", label: "Document merge" }}
      eyebrow={!merge ? "DOCUMENT SETUP" : draft ? "MERGE DRAFT" : "SAVED MERGE"}
      title={merge?.name ?? "Merge"}
      lead={
        merge &&
        (draft
          ? "Your merged document is ready. Check it, then save it."
          : `Merged by ${merge.created_by ?? "someone"} on ${dayText(merge.saved_at ?? merge.created_at)}.`)
      }
      actions={
        canPreview && !draft ? (
          <button type="button" className="secondary" onClick={() => setPreviewOpen(true)}>
            Open preview
          </button>
        ) : undefined
      }
    >
      {draft && <MergeSteps at={3} />}
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {justSaved && merge?.result && (
        <p className="admin-notice admin-notice-ok" role="status">
          {merge.result.template} is now in Source templates. It can be used in document mappings, and a Project Manager can add it to a project as a merged file.{" "}
          <a href={`/admin/templates/${merge.result.template_id}`}>Open the template</a>
        </p>
      )}
      {warnings.map((warning) => (
        <p key={warning} className="admin-notice tpl-warnings" role="status">
          {warning}
        </p>
      ))}
      {!merge && !error && <p className="admin-muted">Loading…</p>}

      {merge && (
        <div className="project-grid tpl-grid">
          <div className="mrg-side">
            {draft && canPreview && (
              <section className="admin-card mrg-check" aria-labelledby="check-title">
                <h2 id="check-title">First, check the document</h2>
                <p className="mrg-help">It opens here in Word view. Nothing is saved yet.</p>
                <button type="button" className="secondary" onClick={() => setPreviewOpen(true)}>
                  Open preview
                </button>
              </section>
            )}
            {draft && canMerge && (
              <section className="admin-card" aria-labelledby="save-title">
                <h2 id="save-title">Then save it as a new template</h2>
                {merge.is_built ? (
                  <form className="admin-form" onSubmit={save}>
                    <label htmlFor="merge-name">Template name</label>
                    <input
                      id="merge-name"
                      value={form.name}
                      onChange={(event) => setForm({ ...form, name: event.target.value })}
                      placeholder="e.g. ICSS Design Specification"
                      maxLength={200}
                      required
                    />
                    <div className="mrg-pair">
                      <div>
                        <label htmlFor="merge-source">Source</label>
                        <select
                          id="merge-source"
                          value={form.source}
                          onChange={(event) => setForm({ ...form, source: event.target.value as TemplateSource })}
                        >
                          {templateSources.map((source) => (
                            <option key={source}>{source}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="merge-label">Version label</label>
                        <input
                          id="merge-label"
                          value={form.version_label}
                          onChange={(event) => setForm({ ...form, version_label: event.target.value })}
                          maxLength={50}
                          required
                        />
                      </div>
                    </div>
                    <label htmlFor="merge-date">Effective date</label>
                    <input
                      id="merge-date"
                      type="date"
                      value={form.effective_date}
                      onChange={(event) => setForm({ ...form, effective_date: event.target.value })}
                      required
                    />
                    <label htmlFor="merge-note">Change note</label>
                    <textarea
                      id="merge-note"
                      rows={3}
                      maxLength={4000}
                      value={form.change_note}
                      onChange={(event) => setForm({ ...form, change_note: event.target.value })}
                    />
                    {formError && (
                      <p className="delete-error" role="alert">
                        {formError}
                      </p>
                    )}
                    <div className="mrg-save">
                      <button className="admin-primary" disabled={Boolean(busy) || !form.name.trim() || !form.version_label.trim()}>
                        {busy === "saving" ? "Saving, this can take a minute…" : "Save template"}
                      </button>
                      <a className="button secondary" href={`/admin/merges/new?from=${merge.id}`}>
                        Change choices
                      </a>
                    </div>
                  </form>
                ) : (
                  <>
                    <p className="admin-muted">The merged document is not ready yet.</p>
                    <button type="button" className="admin-primary" disabled={Boolean(busy)} onClick={() => void rebuild()}>
                      {busy === "building" ? "Making the document…" : "Make merged document"}
                    </button>
                  </>
                )}
              </section>
            )}
            {!draft && (
              <section className="admin-card" aria-labelledby="result-title">
                <h2 id="result-title">New template</h2>
                {merge.result ? (
                  <p className="mrg-result">
                    <a href={`/admin/templates/${merge.result.template_id}`}>{merge.result.template}</a>
                    <small>
                      {merge.result.source} · {merge.result.version_label}
                    </small>
                  </p>
                ) : (
                  <p className="admin-muted">This template was deleted later.</p>
                )}
              </section>
            )}
            <section className="admin-card" aria-labelledby="from-title">
              <h2 id="from-title">Made from</h2>
              <ul className="mrg-made">
                {merge.sources.map((row) => (
                  <li key={row.version_id}>
                    <SourceTag sources={merge.sources} versionId={row.version_id} />
                    <small>
                      {row.source} · {row.version_label}
                    </small>
                  </li>
                ))}
              </ul>
            </section>
            <section className="admin-card" aria-labelledby="choices-title">
              <h2 id="choices-title">What was kept</h2>
              {merge.choices.length === 0 ? (
                <p className="admin-muted">The templates had no section in common.</p>
              ) : (
                <ul className="mrg-choices">
                  {merge.choices.map((choice) => (
                    <li key={choice.key}>
                      <span>{placeText(choice.key)}</span>
                      {choice.chosen_version_id ? (
                        <SourceTag sources={merge.sources} versionId={choice.chosen_version_id} />
                      ) : (
                        <em>{merge.sources.length > 2 ? "All" : "Both"}</em>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="admin-card" aria-labelledby="outline-title">
            <h2 id="outline-title">
              What is in the document <small className="mrg-count">{merge.sections.length} sections</small>
            </h2>
            <ol className="mrg-outline" aria-label="Merged document">
              {merge.sections.map((section, index) => (
                <li
                  key={`${section.id}-${index}`}
                  className={section.level === 1 ? "mrg-chapter" : undefined}
                  style={{ paddingLeft: `${Math.max(0, section.level - 1) * 22 + 8}px` }}
                >
                  {section.number && <b>{section.number}</b>}
                  <span>{section.is_front_matter ? coverPages : section.title}</span>
                  {section.is_mandatory && <em>Mandatory</em>}
                  <SourceTag sources={merge.sources} versionId={section.version_id} />
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      {previewOpen && merge && (
        <OfficeViewer title={merge.name} load={() => previewMerge(merge.id)} onClose={() => setPreviewOpen(false)} />
      )}
    </PageFrame>
  );
}

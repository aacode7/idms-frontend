"use client";

import { useEffect, useMemo, useState } from "react";
import { errorText } from "../../lib/api/client";
import type { ViewerConfig } from "../../lib/api/office";
import {
  buildMerge,
  compareTemplates,
  createMerge,
  deleteMerge,
  getMerge,
  type ComparedSection,
  type MergeChoice,
  type MergeSource,
} from "../../lib/api/template-merges";
import { listTemplates, listVersions, previewSection, type Template, type TemplateVersion } from "../../lib/api/templates";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { EmptyList } from "../empty-list";
import { OfficeViewer } from "../office/office-viewer";
import { colourOf, coverPages, MergeSteps, nameOf, placeText, SourceTag } from "./merge-parts";
import { inEffect } from "./template-detail";

type Pick = { key: number; templateId: string; versionId: string };
/** A section id to keep, or "both". */
type Picks = Record<string, string>;

const mostTemplates = 5;
const places = ["First", "Second", "Third", "Fourth", "Fifth"];
let keys = 0;
const newPick = (): Pick => ({ key: ++keys, templateId: "", versionId: "" });

/** Steps 1 and 2 of a merge. `fromId` reopens the choices of an earlier draft. */
export function MergeBuilder({ fromId }: { fromId: string | null }) {
  const { mode, can } = useAuth();
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [versions, setVersions] = useState<Record<string, TemplateVersion[]>>({});
  const [picks, setPicks] = useState<Pick[]>(() => [newPick(), newPick()]);
  const [step, setStep] = useState<1 | 2>(1);
  const [sources, setSources] = useState<MergeSource[]>([]);
  const [rows, setRows] = useState<ComparedSection[]>([]);
  const [choices, setChoices] = useState<Picks>({});
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<"" | "comparing" | "building">("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ title: string; load: () => Promise<ViewerConfig> } | null>(null);

  async function loadVersions(templateId: string) {
    const list = versions[templateId] ?? (await listVersions(templateId));
    setVersions((current) => ({ ...current, [templateId]: list }));
    return list;
  }

  async function compare(versionIds: string[], earlier: Picks) {
    setBusy("comparing");
    setError("");
    try {
      const found = await compareTemplates(versionIds);
      const next: Picks = {};
      for (const row of found.sections) {
        if (row.sections.length < 2) continue;
        const before = earlier[row.key];
        if (before === "both" || row.sections.some((section) => section.id === before)) next[row.key] = before;
        else if (row.same_content) next[row.key] = row.sections[0].id;
      }
      setSources(found.sources);
      setRows(found.sections);
      setChoices(next);
      setShowAll(false);
      setStep(2);
      window.scrollTo(0, 0);
    } catch (failure) {
      setError(errorText(failure, "The templates could not be compared."));
    } finally {
      setBusy("");
    }
  }

  useEffect(() => {
    if (mode === "checking") return;
    listTemplates({ active: true })
      .then((list) => setTemplates(list.filter((row) => row.version_count > 0)))
      .catch((failure) => {
        setTemplates([]);
        setError(errorText(failure, "The templates could not be loaded."));
      });
    if (!fromId) return;
    getMerge(fromId)
      .then(async (merge) => {
        await Promise.all(merge.sources.map((row) => loadVersions(row.template_id)));
        setPicks(merge.sources.map((row) => ({ ...newPick(), templateId: row.template_id, versionId: row.version_id })));
        await compare(
          merge.sources.map((row) => row.version_id),
          Object.fromEntries(merge.choices.map((row) => [row.key, row.chosen_section_id ?? "both"])),
        );
      })
      .catch((failure) => setError(errorText(failure, "The draft could not be opened.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, fromId]);

  async function pickTemplate(key: number, templateId: string) {
    const change = (versionId: string) =>
      setPicks((list) => list.map((row) => (row.key === key ? { ...row, templateId, versionId } : row)));
    change("");
    if (!templateId) return;
    try {
      const list = await loadVersions(templateId);
      const free = list.filter((row) => !picks.some((pick) => pick.key !== key && pick.versionId === row.id));
      change((free.find(inEffect) ?? free[0])?.id ?? "");
    } catch (failure) {
      setError(errorText(failure, "The versions could not be loaded."));
    }
  }

  const move = (index: number, by: number) =>
    setPicks((list) => {
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });

  const byKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
  /** The section above this one that is kept from every template, if any. */
  const insideBoth = (row: ComparedSection) => {
    for (let at = row.parent_key; at; at = byKey.get(at)?.parent_key ?? null) if (choices[at] === "both") return true;
    return false;
  };
  const shared = rows.filter((row) => row.sections.length > 1);
  const open = shared.filter((row) => !choices[row.key] && !insideBoth(row));
  /** Answers what is still open. Keeping all of a chapter settles what is inside it. */
  const fillRest = (value: string) =>
    setChoices((current) => {
      const next = { ...current };
      const settled = (row: ComparedSection) => {
        for (let at = row.parent_key; at; at = byKey.get(at)?.parent_key ?? null) if (next[at] === "both") return true;
        return false;
      };
      for (const row of shared) {
        if (next[row.key] || settled(row)) continue;
        const section = value === "both" ? "both" : row.sections.find((item) => item.version_id === value)?.id;
        if (section) next[row.key] = section;
      }
      return next;
    });

  async function build() {
    setBusy("building");
    setError("");
    let draft = "";
    try {
      const body: MergeChoice[] = shared
        .filter((row) => !insideBoth(row))
        .map((row) =>
          choices[row.key] === "both"
            ? { key: row.key, choice: "keep_both", chosen_section_id: null }
            : { key: row.key, choice: "keep_one", chosen_section_id: choices[row.key] },
        );
      draft = (await createMerge(sources.map((row) => row.version_id), body)).id;
      await buildMerge(draft);
      if (fromId) await deleteMerge(fromId).catch(() => undefined);
      window.location.assign(`/admin/merges/${draft}`);
    } catch (failure) {
      if (draft) void deleteMerge(draft).catch(() => undefined);
      setError(errorText(failure, "The merged document could not be made."));
      setBusy("");
    }
  }

  const ids = picks.map((row) => row.versionId);
  const complete = ids.every(Boolean) && new Set(ids).size === ids.length;
  const many = sources.length > 2;
  const both = many ? "Keep all of them" : "Keep both";
  const questions = shared.filter((row) => !insideBoth(row));
  const toChoose = questions.filter((row) => !row.same_content);
  const equal = questions.filter((row) => row.same_content);
  const chosen = toChoose.filter((row) => choices[row.key]).length;
  const titleOf = (row: ComparedSection) => (row.is_front_matter ? coverPages : row.title);

  const card = (row: ComparedSection) => (
    <li key={row.key} className={choices[row.key] ? "mrg-question mrg-answered" : "mrg-question"}>
      <div className="mrg-question-head">
        <div>
          <h3>{titleOf(row)}</h3>
          <p>
            {row.is_front_matter
              ? "Everything before the first heading"
              : row.parent_key
                ? `Inside ${placeText(row.parent_key)}`
                : "Main chapter"}
            {" · "}
            {row.sections.length === 2 && !many ? "found in both templates" : `found in ${row.sections.length} templates`}
          </p>
        </div>
        <span className="mrg-state">{choices[row.key] ? "✓ Chosen" : "Please choose"}</span>
      </div>
      <div
        className={`mrg-cards mrg-cards-${Math.min(row.sections.length, 3)}`}
        role="radiogroup"
        aria-label={`Keep for ${titleOf(row)}`}
      >
        {row.sections.map((section) => {
          const name = nameOf(sources, section.version_id);
          return (
            <div key={section.id} className={`mrg-card ${colourOf(sources, section.version_id)}`}>
              <label>
                <input
                  type="radio"
                  name={row.key}
                  aria-label={`Keep ${name}`}
                  checked={choices[row.key] === section.id}
                  onChange={() => setChoices((current) => ({ ...current, [row.key]: section.id }))}
                />
                <strong>{name}</strong>
                <span className="mrg-excerpt">
                  {section.excerpt || <i>{section.pictures ? "No text, only pictures." : "Only the heading, no text below it."}</i>}
                </span>
              </label>
              <button
                type="button"
                aria-label={`Read ${titleOf(row)} in ${name}`}
                onClick={() =>
                  setPreview({ title: `${titleOf(row)} · ${name}`, load: () => previewSection(section.id) })
                }
              >
                Read full section
                {section.pictures ? ` (${section.pictures} ${section.pictures === 1 ? "picture" : "pictures"})` : ""}
              </button>
            </div>
          );
        })}
        <label className="mrg-both">
          <input
            type="radio"
            name={row.key}
            aria-label={both}
            checked={choices[row.key] === "both"}
            onChange={() => setChoices((current) => ({ ...current, [row.key]: "both" }))}
          />
          <strong>{both}</strong>
          <span>One after the other, each with its own sub-sections</span>
        </label>
      </div>
    </li>
  );

  if (mode !== "checking" && !can("templates", "create"))
    return (
      <PageFrame back={{ href: "/admin/merges", label: "Document merge" }} eyebrow="DOCUMENT SETUP" title="New merge">
        <p className="admin-notice admin-notice-error" role="alert">
          Your role cannot merge templates.
        </p>
      </PageFrame>
    );

  return (
    <PageFrame
      wide
      back={{ href: "/admin/merges", label: "Document merge" }}
      eyebrow="DOCUMENT SETUP"
      title="New merge"
      lead={
        step === 1
          ? "Pick the templates you want to join into one."
          : "Some sections are in more than one template. Click the one you want to keep."
      }
    >
      <MergeSteps at={step} />
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}

      {step === 1 && (
        <section className="admin-card mrg-choose" aria-labelledby="choose-title">
          <h2 id="choose-title">Which templates do you want to join?</h2>
          <p className="mrg-help">
            The first template decides the order of the chapters and how the document looks. Use the arrows to change the
            order.
          </p>
          {!templates && <p className="admin-muted">Loading templates…</p>}
          {templates?.length === 0 && !error && (
            <EmptyList what="active template with a Word file" href="/admin/templates" canAdd where="Source templates" />
          )}
          {templates && templates.length > 0 && (
            <>
              <ol className="mrg-picks">
                {picks.map((pick, index) => (
                  <li key={pick.key}>
                    <span className={`mrg-dot mrg-c${index + 1}`} aria-hidden="true">
                      {index + 1}
                    </span>
                    <label>
                      {places[index]} template
                      <select
                        aria-label={`Template ${index + 1}`}
                        value={pick.templateId}
                        onChange={(event) => void pickTemplate(pick.key, event.target.value)}
                      >
                        <option value="">Choose a template</option>
                        {templates.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.source} · {row.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Version
                      <select
                        aria-label={`Version of template ${index + 1}`}
                        value={pick.versionId}
                        disabled={!pick.templateId}
                        onChange={(event) =>
                          setPicks((list) =>
                            list.map((row) => (row.key === pick.key ? { ...row, versionId: event.target.value } : row)),
                          )
                        }
                      >
                        <option value="">{pick.templateId ? "Choose a version" : "—"}</option>
                        {(versions[pick.templateId] ?? []).map((row) => (
                          <option
                            key={row.id}
                            value={row.id}
                            disabled={picks.some((other) => other.key !== pick.key && other.versionId === row.id)}
                          >
                            {row.version_label} · {row.section_count} sections{inEffect(row) ? "" : " · not in effect yet"}
                          </option>
                        ))}
                      </select>
                    </label>
                    <span className="mrg-pick-actions">
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`Move template ${index + 1} up`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`Move template ${index + 1} down`}
                        disabled={index === picks.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`Remove template ${index + 1}`}
                        disabled={picks.length <= 2}
                        onClick={() => setPicks((list) => list.filter((row) => row.key !== pick.key))}
                      >
                        ✕
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
              {picks.length < mostTemplates && (
                <button type="button" className="secondary mrg-add" onClick={() => setPicks((list) => [...list, newPick()])}>
                  ＋ Add another template
                </button>
              )}
              <div className="mrg-foot">
                <p role="status">
                  {busy === "comparing"
                    ? "Comparing the sections…"
                    : complete
                      ? "Next, you choose what to keep where they overlap."
                      : "Choose at least two different templates or versions."}
                </p>
                <button
                  type="button"
                  className="admin-primary"
                  disabled={!complete || Boolean(busy)}
                  onClick={() => void compare(ids, choices)}
                >
                  {busy === "comparing" ? "Comparing…" : "Next"}
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {step === 2 && (
        <section className="admin-card" aria-labelledby="keep-title">
          <div className="mrg-top">
            <div>
              <h2 id="keep-title">
                {toChoose.length === 0
                  ? "Nothing to choose"
                  : `${toChoose.length} ${toChoose.length === 1 ? "section needs" : "sections need"} your choice`}
              </h2>
              <p className="mrg-help">
                {toChoose.length === 0
                  ? "No section differs between these templates. You can make the document now."
                  : "All other sections are added for you."}
              </p>
            </div>
            <div className="admin-filters" role="group" aria-label="Show">
              <button type="button" aria-pressed={!showAll} onClick={() => setShowAll(false)}>
                My choices <span>{toChoose.length}</span>
              </button>
              <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>
                Whole document <span>{rows.length}</span>
              </button>
            </div>
          </div>

          {!showAll && open.length > 1 && (
            <div className="mrg-rest" role="group" aria-label="Choose for all the rest">
              <span>Quick choice for all {open.length} left:</span>
              {sources.map((row) => (
                <button
                  key={row.version_id}
                  type="button"
                  className="secondary"
                  aria-label={`Keep ${nameOf(sources, row.version_id)} for the rest`}
                  onClick={() => fillRest(row.version_id)}
                >
                  {nameOf(sources, row.version_id)}
                </button>
              ))}
              <button type="button" className="secondary" aria-label={`${both} for the rest`} onClick={() => fillRest("both")}>
                {both}
              </button>
            </div>
          )}

          {!showAll && (
            <>
              <ul className="mrg-questions" aria-label="Sections to choose">
                {toChoose.map(card)}
              </ul>
              {equal.length > 0 && (
                <details className="mrg-equal">
                  <summary>
                    {equal.length} {equal.length === 1 ? "section is" : "sections are"} exactly the same, so{" "}
                    {equal.length === 1 ? "it is" : "each is"} kept once
                  </summary>
                  <ul className="mrg-questions" aria-label="Sections that are the same">
                    {equal.map(card)}
                  </ul>
                </details>
              )}
            </>
          )}

          {showAll && (
            <ul className="mrg-list" aria-label="Whole document">
              {rows.map((row) => {
                const choice = choices[row.key];
                const kept =
                  row.sections.length === 1 || choice === "both" || insideBoth(row)
                    ? row.sections
                    : row.sections.filter((section) => section.id === choice);
                return (
                  <li
                    key={row.key}
                    className={row.level === 1 ? "mrg-chapter" : undefined}
                    style={{ paddingLeft: `${Math.max(0, row.level - 1) * 24 + 8}px` }}
                  >
                    <span>{titleOf(row)}</span>
                    <span className="mrg-from">
                      {kept.length === 0 && <em>Not chosen yet</em>}
                      {kept.map((section) => (
                        <SourceTag key={section.id} sources={sources} versionId={section.version_id} />
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mrg-foot mrg-foot-sticky">
            <div className="mrg-progress" role="status">
              <span>
                {busy === "building"
                  ? "Joining the sections. Large templates can take a few minutes, please keep this page open."
                  : open.length === 0
                    ? "All done. You can make the document."
                    : `${chosen} of ${toChoose.length} chosen`}
              </span>
              {toChoose.length > 0 && <progress max={toChoose.length} value={chosen} aria-label="Choices made" />}
            </div>
            <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => setStep(1)}>
              Back
            </button>
            <button
              type="button"
              className="admin-primary"
              disabled={open.length > 0 || Boolean(busy)}
              onClick={() => void build()}
            >
              {busy === "building" ? "Making the document…" : "Make merged document"}
            </button>
          </div>
        </section>
      )}

      {preview && <OfficeViewer title={preview.title} load={preview.load} onClose={() => setPreview(null)} />}
    </PageFrame>
  );
}

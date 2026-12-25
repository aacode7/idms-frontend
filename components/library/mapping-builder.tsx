"use client";

import { DragEvent, FormEvent, useEffect, useRef, useState } from "react";
import { errorText } from "../../lib/api/client";
import {
  checkCount,
  checkItems,
  createMapping,
  getMapping,
  updateMapping,
  type MappingCheck,
  type MappingItemInput,
} from "../../lib/api/mappings";
import { listCustomerTypes, listScopes, type SimpleEntry } from "../../lib/api/master-data";
import type { ViewerConfig } from "../../lib/api/office";
import {
  getVersion,
  listTemplates,
  listVersions,
  previewSection,
  type Template,
  type TemplateSection,
  type TemplateVersion,
} from "../../lib/api/templates";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { OfficeViewer } from "../office/office-viewer";

export type OutlineItem = {
  key: string;
  title: string;
  level: number;
  source_section_id: string | null;
  /** Where the section comes from, e.g. "GES · Rev 4 · 2.1". */
  source: string | null;
};

let keys = 0;
const nextKey = () => `item-${++keys}`;

/** Level 1 first; each item at most one level deeper than the one above. */
export function normalize(items: OutlineItem[]): OutlineItem[] {
  let previous = 0;
  return items.map((item) => {
    const level = Math.max(1, Math.min(item.level, previous + 1));
    previous = level;
    return level === item.level ? item : { ...item, level };
  });
}

/** The section and everything under it, in order. */
function subtree(sections: TemplateSection[], index: number) {
  const top = sections[index];
  const rows = [top];
  for (let at = index + 1; at < sections.length; at += 1) {
    if (sections[at].level <= top.level) break;
    rows.push(sections[at]);
  }
  return rows;
}

type Drag = { kind: "section"; index: number; withChildren: boolean } | { kind: "item"; index: number };

export function MappingBuilder({ mappingId }: { mappingId: string | null }) {
  const { mode, can } = useAuth();
  const canSave = mappingId ? can("templates", "edit") : can("templates", "create");

  const [name, setName] = useState("");
  const [customerTypeId, setCustomerTypeId] = useState("");
  const [scopeIds, setScopeIds] = useState<string[]>([]);
  // A saved mapping keeps deactivated values it already uses; nothing new can pick them.
  const [kept, setKept] = useState<{ customerTypeId: string; scopeIds: string[] }>({ customerTypeId: "", scopeIds: [] });
  const [active, setActive] = useState(true);
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [loaded, setLoaded] = useState(!mappingId);
  const [customerTypes, setCustomerTypes] = useState<SimpleEntry[]>([]);
  const [scopes, setScopes] = useState<SimpleEntry[]>([]);

  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [versionId, setVersionId] = useState("");
  const [sections, setSections] = useState<TemplateSection[]>([]);
  const [sectionFilter, setSectionFilter] = useState("");

  const [check, setCheck] = useState<MappingCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{ title: string; load: () => Promise<ViewerConfig> } | null>(null);

  const versionLabel = versions.find((row) => row.id === versionId)?.version_label ?? "";
  const template = templates.find((row) => row.id === templateId);

  useEffect(() => {
    if (mode === "checking") return;
    listCustomerTypes().then(setCustomerTypes).catch(() => undefined);
    listScopes().then(setScopes).catch(() => undefined);
    listTemplates({ active: true })
      .then((list) => {
        setTemplates(list);
        setTemplateId((current) => current || list.find((row) => row.latest_version)?.id || "");
      })
      .catch((failure) => setError(errorText(failure, "Templates could not be loaded.")));
    if (!mappingId) return;
    getMapping(mappingId)
      .then((mapping) => {
        setName(mapping.document_name);
        setCustomerTypeId(mapping.customer_type_id);
        setScopeIds(mapping.scopes.map((scope) => scope.id));
        setKept({ customerTypeId: mapping.customer_type_id, scopeIds: mapping.scopes.map((scope) => scope.id) });
        setActive(mapping.is_active);
        setItems(
          mapping.items.map((item) => ({
            key: nextKey(),
            title: item.title,
            level: item.level,
            source_section_id: item.source_section_id,
            source: item.source_section_id
              ? [item.template_source, item.template, item.version_label, item.source_number]
                  .filter(Boolean)
                  .join(" · ")
              : null,
          })),
        );
        setLoaded(true);
      })
      .catch((failure) => setError(errorText(failure, "The mapping could not be loaded.")));
  }, [mode, mappingId]);

  useEffect(() => {
    if (!templateId) return;
    listVersions(templateId)
      .then((list) => {
        setVersions(list);
        setVersionId(list[0]?.id ?? "");
      })
      .catch(() => setVersions([]));
  }, [templateId]);

  useEffect(() => {
    if (!versionId) {
      setSections([]);
      return;
    }
    getVersion(versionId)
      .then((detail) => setSections(detail.sections))
      .catch(() => setSections([]));
  }, [versionId]);

  // The FRS check runs on the unsaved outline, shortly after each change.
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => {
      setChecking(true);
      checkItems(toInput(items))
        .then(setCheck)
        .catch(() => setCheck(null))
        .finally(() => setChecking(false));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [items, loaded]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const change = (next: OutlineItem[]) => {
    setItems(normalize(next));
    setDirty(true);
    setNotice("");
  };

  const fromSections = (rows: TemplateSection[], baseLevel: number): OutlineItem[] => {
    const top = Math.max(rows[0]?.level ?? 1, 1);
    return rows.map((section) => ({
      key: nextKey(),
      title: section.title,
      level: baseLevel + Math.max(section.level, 1) - top,
      source_section_id: section.id,
      source: [template?.source, template?.name, versionLabel, section.number].filter(Boolean).join(" · "),
    }));
  };

  const insertSections = (index: number, withChildren: boolean, at: number) => {
    const rows = withChildren ? subtree(sections, index) : [sections[index]];
    const above = items[at - 1];
    const level = Math.max(1, Math.min(Math.max(rows[0].level, 1), (above?.level ?? 0) + 1));
    change([...items.slice(0, at), ...fromSections(rows, level), ...items.slice(at)]);
  };

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to > items.length || from === to) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, moved);
    change(next);
  };

  const shift = (index: number, delta: number) =>
    change(items.map((item, at) => (at === index ? { ...item, level: item.level + delta } : item)));

  const onDrop = (event: DragEvent, at: number) => {
    event.preventDefault();
    const current = drag.current;
    drag.current = null;
    setDropAt(null);
    if (!current) return;
    if (current.kind === "section") insertSections(current.index, current.withChildren, at);
    else moveItem(current.index, at);
  };

  const dropZone = (at: number) => ({
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      if (dropAt !== at) setDropAt(at);
    },
    onDrop: (event: DragEvent) => onDrop(event, at),
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!customerTypeId) {
      setError("Choose the customer type.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    const body = {
      document_name: name.trim(),
      customer_type_id: customerTypeId,
      scope_ids: scopeIds,
      is_active: active,
      items: toInput(items),
    };
    try {
      const saved = mappingId ? await updateMapping(mappingId, body) : await createMapping(body);
      setCheck(saved.check);
      setDirty(false);
      if (!mappingId) {
        window.location.assign(`/admin/mappings/${saved.id}`);
        return;
      }
      setNotice(
        checkCount(saved.check) > 0
          ? "The mapping was saved with warnings. See the check on the right."
          : "The mapping was saved.",
      );
    } catch (failure) {
      setError(errorText(failure, "The mapping could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  const term = sectionFilter.trim().toLowerCase();
  const used = new Set(items.map((item) => item.source_section_id).filter(Boolean));

  return (
    <PageFrame
      back={{ href: "/admin/mappings", label: "Document mappings" }}
      eyebrow="DOCUMENT MAPPING"
      title={mappingId ? name || "Mapping" : "New mapping"}
      lead="Drag sections from a template into the outline, or use the ＋ buttons. Indent with → and ←."
    >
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
      {!loaded && !error && <p className="admin-muted">Loading mapping…</p>}
      {loaded && (
        <form onSubmit={save}>
          <section className="admin-card map-details" aria-label="Mapping details">
            <label>
              Document name
              <input
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setDirty(true);
                }}
                maxLength={300}
                required
                disabled={!canSave}
              />
            </label>
            <label>
              Customer type
              <select
                value={customerTypeId}
                onChange={(event) => {
                  setCustomerTypeId(event.target.value);
                  setDirty(true);
                }}
                required
                disabled={!canSave}
              >
                <option value="" disabled>
                  Choose a customer type
                </option>
                {customerTypes.filter((row) => row.is_active || row.id === kept.customerTypeId).map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="map-scopes">
              <legend>Scopes</legend>
              {scopes.length === 0 && <span className="admin-muted">No scopes defined.</span>}
              {scopes.filter((scope) => scope.is_active || kept.scopeIds.includes(scope.id)).map((scope) => (
                <label key={scope.id} className="admin-check">
                  <input
                    type="checkbox"
                    checked={scopeIds.includes(scope.id)}
                    disabled={!canSave}
                    onChange={(event) => {
                      setScopeIds(
                        event.target.checked
                          ? [...scopeIds, scope.id]
                          : scopeIds.filter((id) => id !== scope.id),
                      );
                      setDirty(true);
                    }}
                  />
                  {scope.name}
                </label>
              ))}
            </fieldset>
            <label className="admin-check">
              <input
                type="checkbox"
                checked={active}
                disabled={!canSave}
                onChange={(event) => {
                  setActive(event.target.checked);
                  setDirty(true);
                }}
              />
              Active
            </label>
            {canSave && (
              <button className="admin-primary map-save" disabled={saving}>
                {saving ? "Saving…" : dirty || !mappingId ? "Save mapping" : "Saved"}
              </button>
            )}
          </section>

          <div className="map-grid">
            <section className="admin-card map-source" aria-labelledby="source-title">
              <h2 id="source-title">Template sections</h2>
              <div className="map-source-pick">
                <select aria-label="Template" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
                  {templates.length === 0 && <option value="">No templates</option>}
                  {templates.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.source} · {row.name}
                    </option>
                  ))}
                </select>
                <select aria-label="Version" value={versionId} onChange={(event) => setVersionId(event.target.value)}>
                  {versions.length === 0 && <option value="">No versions</option>}
                  {versions.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.version_label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="search"
                aria-label="Filter sections"
                placeholder="Filter sections…"
                value={sectionFilter}
                onChange={(event) => setSectionFilter(event.target.value)}
              />
              <ol className="map-list">
                {sections.map((section, index) => {
                  if (term && !section.title.toLowerCase().includes(term)) return null;
                  const hasChildren = sections[index + 1]?.level > section.level;
                  return (
                    <li
                      key={section.id}
                      draggable={canSave}
                      onDragStart={() => {
                        drag.current = { kind: "section", index, withChildren: false };
                      }}
                      className={used.has(section.id) ? "map-used" : undefined}
                      style={{ paddingLeft: `${Math.max(0, section.level - 1) * 16 + 8}px` }}
                    >
                      <span className="map-title">
                        {section.number && <b>{section.number}</b>}
                        {section.title}
                        {section.is_mandatory && <em className="map-mandatory">Mandatory</em>}
                        {used.has(section.id) && <em>In outline</em>}
                      </span>
                      <span className="map-row-actions">
                        <button
                          type="button"
                          className="map-icon"
                          title="Preview"
                          aria-label={`Preview ${section.title}`}
                          onClick={() => setPreview({ title: section.title, load: () => previewSection(section.id) })}
                        >
                          👁
                        </button>
                        {canSave && hasChildren && (
                          <button
                            type="button"
                            className="map-icon"
                            title="Add with its subsections"
                            aria-label={`Add ${section.title} with subsections`}
                            onClick={() => insertSections(index, true, items.length)}
                          >
                            ⊕
                          </button>
                        )}
                        {canSave && (
                          <button
                            type="button"
                            className="map-icon"
                            title="Add to the outline"
                            aria-label={`Add ${section.title}`}
                            onClick={() => insertSections(index, false, items.length)}
                          >
                            ＋
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className="admin-card map-outline" aria-labelledby="outline-title">
              <h2 id="outline-title">
                Document outline <span className="admin-muted">{items.length} sections</span>
              </h2>
              <ol className="map-list" aria-label="Outline">
                {items.map((item, index) => (
                  <li
                    key={item.key}
                    draggable={canSave}
                    onDragStart={() => {
                      drag.current = { kind: "item", index };
                    }}
                    {...dropZone(index)}
                    className={dropAt === index ? "map-drop-before" : undefined}
                    style={{ paddingLeft: `${(item.level - 1) * 22 + 8}px` }}
                  >
                    <span className="map-handle" aria-hidden="true">
                      ⋮⋮
                    </span>
                    <span className="map-item">
                      <input
                        aria-label={`Section ${index + 1} title`}
                        value={item.title}
                        disabled={!canSave}
                        onChange={(event) =>
                          change(items.map((row, at) => (at === index ? { ...row, title: event.target.value } : row)))
                        }
                        maxLength={300}
                      />
                      <small title={item.source ?? undefined}>{item.source ?? "New empty section"}</small>
                    </span>
                    {canSave && (
                      <span className="map-row-actions">
                        <button type="button" className="map-icon" aria-label={`Outdent ${item.title}`} disabled={item.level <= 1} onClick={() => shift(index, -1)}>
                          ←
                        </button>
                        <button
                          type="button"
                          className="map-icon"
                          aria-label={`Indent ${item.title}`}
                          disabled={index === 0 || item.level > items[index - 1].level}
                          onClick={() => shift(index, 1)}
                        >
                          →
                        </button>
                        <button type="button" className="map-icon" aria-label={`Move ${item.title} up`} disabled={index === 0} onClick={() => moveItem(index, index - 1)}>
                          ↑
                        </button>
                        <button
                          type="button"
                          className="map-icon"
                          aria-label={`Move ${item.title} down`}
                          disabled={index === items.length - 1}
                          onClick={() => moveItem(index, index + 2)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="map-icon map-remove"
                          aria-label={`Remove ${item.title}`}
                          onClick={() => change(items.filter((_, at) => at !== index))}
                        >
                          ✕
                        </button>
                      </span>
                    )}
                  </li>
                ))}
                <li
                  className={`map-end${dropAt === items.length ? " map-drop-before" : ""}`}
                  {...dropZone(items.length)}
                  onDragLeave={() => setDropAt(null)}
                >
                  {items.length === 0 ? "Drag sections here to start the outline." : "Drop here to add at the end."}
                </li>
              </ol>
              {canSave && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    change([...items, { key: nextKey(), title: "New section", level: 1, source_section_id: null, source: null }])
                  }
                >
                  ＋ New empty section
                </button>
              )}
            </section>

            <CheckPanel check={check} checking={checking} />
          </div>
        </form>
      )}
      {preview && <OfficeViewer title={preview.title} load={preview.load} onClose={() => setPreview(null)} />}
    </PageFrame>
  );
}

const toInput = (items: OutlineItem[]): MappingItemInput[] =>
  items.map((item) => ({
    title: item.title.trim() || "Untitled section",
    level: item.level,
    source_section_id: item.source_section_id,
  }));

function CheckPanel({ check, checking }: { check: MappingCheck | null; checking: boolean }) {
  const label = (row: { source_number: string | null; source_title: string; template_source: string }) =>
    `${row.template_source} ${row.source_number ? `${row.source_number} ` : ""}${row.source_title}`;
  return (
    <aside className="admin-card map-check" aria-labelledby="check-title" aria-busy={checking}>
      <h2 id="check-title">Check</h2>
      {!check ? (
        <p className="admin-muted">{checking ? "Checking…" : "Add sections to check the outline."}</p>
      ) : (
        <>
          {checkCount(check) === 0 && (
            <p className="map-check-ok">No duplicates and no missing mandatory sections.</p>
          )}
          {check.missing_mandatory.length > 0 && (
            <div className="map-check-group map-check-bad">
              <strong>Missing mandatory ({check.missing_mandatory.length})</strong>
              <ul>
                {check.missing_mandatory.map((row) => (
                  <li key={row.source_section_id}>{label(row)}</li>
                ))}
              </ul>
            </div>
          )}
          {check.duplicates.length > 0 && (
            <div className="map-check-group map-check-bad">
              <strong>Used more than once ({check.duplicates.length})</strong>
              <ul>
                {check.duplicates.map((row) => (
                  <li key={row.source_section_id}>
                    {label(row)} × {row.times}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {check.unknown_sections.length > 0 && (
            <div className="map-check-group map-check-bad">
              <strong>Template sections that no longer exist ({check.unknown_sections.length})</strong>
            </div>
          )}
          {check.new_sections.length > 0 && (
            <div className="map-check-group">
              <strong>New empty sections ({check.new_sections.length})</strong>
              <ul>
                {check.new_sections.map((title, index) => (
                  <li key={`${title}-${index}`}>{title}</li>
                ))}
              </ul>
            </div>
          )}
          {check.unmapped.length > 0 && (
            <details className="map-check-group">
              <summary>Template sections not used ({check.unmapped.length})</summary>
              <ul>
                {check.unmapped.map((row) => (
                  <li key={row.source_section_id}>{label(row)}</li>
                ))}
              </ul>
            </details>
          )}
          <p className="admin-field-hint">Saving is allowed with warnings.</p>
        </>
      )}
    </aside>
  );
}

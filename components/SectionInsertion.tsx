"use client";

import { useEffect, useState } from "react";

export type SectionInsertionRequest = {
  section: string;
  position: string;
  kind: "paragraph" | "table" | "picture";
  text: string;
  cells: string[][];
  image_base64: string;
};

export type InsertionSection = {
  key: string;
  title: string;
  level: number;
  positions: { key: string; label: string }[];
};

export function SectionInsertion({ api, versionId, disabled, onInsert }: {
  api: string;
  versionId: string;
  disabled: boolean;
  onInsert: (request: SectionInsertionRequest) => void;
}) {
  const [sections, setSections] = useState<InsertionSection[]>([]);
  const [sectionKey, setSectionKey] = useState("");
  const [position, setPosition] = useState("");
  const [kind, setKind] = useState<SectionInsertionRequest["kind"]>("paragraph");
  const [text, setText] = useState("");
  const [rows, setRows] = useState(2);
  const [columns, setColumns] = useState(2);
  const [cells, setCells] = useState<string[][]>([["", ""], ["", ""]]);
  const [picture, setPicture] = useState("");
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState("Loading insertion positions…");
  const [retry, setRetry] = useState(0);
  const section = sections.find(item => item.key === sectionKey);

  useEffect(() => {
    const controller = new AbortController();
    setSections([]);
    setSectionKey("");
    setPosition("");
    setNotice("Loading insertion positions…");
    fetch(`${api}/versions/${versionId}/insertion-locations`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Could not load section positions. Retry to load them again.");
        const data = await response.json();
        if (controller.signal.aborted) return;
        setSections(data.sections);
        setNotice(data.sections.length ? "Choose a section and an insertion position." : "No supported insertion positions were found.");
      })
      .catch(error => { if (!controller.signal.aborted) setNotice(error.message); });
    return () => controller.abort();
  }, [api, versionId, retry]);

  function resize(nextRows: number, nextColumns: number) {
    setRows(nextRows);
    setColumns(nextColumns);
    setCells(previous => Array.from({ length: nextRows }, (_, row) =>
      Array.from({ length: nextColumns }, (_, column) => previous[row]?.[column] ?? "")));
  }

  return (
    <details className="editor-section-insertion">
      <summary>Insert into a selected section</summary>
      <p className="muted">Choose the section and exact position below. Existing content stays protected. Inserting saves field edits first, creates a new version, and reopens the editor.</p>
      <fieldset disabled={disabled || reading}>
        <div className="editor-insertion-target">
          <label>Section
            <select aria-label="Insertion section" value={sectionKey} onChange={event => {
              setSectionKey(event.target.value);
              setPosition("");
            }}>
              <option value="">Choose a section</option>
              {sections.map(item => <option key={item.key} value={item.key}>{"　".repeat(Math.max(0, item.level - 1))}{item.title}</option>)}
            </select>
          </label>
          <label>Position within section
            <select aria-label="Insertion position" value={position} disabled={!section} onChange={event => setPosition(event.target.value)}>
              <option value="">Choose a position</option>
              {section?.positions.map((item, index) => <option key={item.key} value={item.key}>{index + 1}. {item.label}</option>)}
            </select>
          </label>
          <label>Content type
            <select value={kind} onChange={event => setKind(event.target.value as SectionInsertionRequest["kind"])}>
              <option value="paragraph">Paragraph</option>
              <option value="table">Table</option>
              <option value="picture">Picture</option>
            </select>
          </label>
        </div>
        {kind === "paragraph" && <label>Paragraph text
          <textarea value={text} maxLength={50000} rows={3} onChange={event => setText(event.target.value)} />
        </label>}
        {kind === "table" && <>
          <div className="editor-insertion-target">
            <label>Rows<select value={rows} onChange={event => resize(Number(event.target.value), columns)}>
              {Array.from({ length: 30 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select></label>
            <label>Columns<select value={columns} onChange={event => resize(rows, Number(event.target.value))}>
              {Array.from({ length: 15 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select></label>
          </div>
          <div className="editor-insertion-table"><table aria-label="New table content"><tbody>
            {cells.map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, columnIndex) => <td key={columnIndex}>
              <input aria-label={`Row ${rowIndex + 1}, column ${columnIndex + 1}`} value={value} maxLength={5000}
                onChange={event => setCells(previous => previous.map((r, i) => i === rowIndex ? r.map((cell, j) => j === columnIndex ? event.target.value : cell) : r))} />
            </td>)}</tr>)}
          </tbody></table></div>
        </>}
        {kind === "picture" && <label>Picture (PNG or JPEG, up to 10 MB)
          <input type="file" accept="image/png,image/jpeg" onChange={async event => {
            const file = event.target.files?.[0];
            setPicture("");
            if (!file) return;
            if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 10 * 1024 * 1024) {
              setNotice("Choose a PNG or JPEG picture up to 10 MB.");
              event.target.value = "";
              return;
            }
            setReading(true);
            try {
              const result = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result).split(",")[1]);
                reader.onerror = () => reject(new Error("Picture could not be read. Choose it again."));
                reader.readAsDataURL(file);
              });
              setPicture(result);
              setNotice(`Ready to insert ${file.name}.`);
            } catch (error) { setNotice((error as Error).message); }
            finally { setReading(false); }
          }} />
        </label>}
        {section && position && <p className="editor-insertion-confirmation">Insert in <strong>{section.title}</strong> — {section.positions.find(item => item.key === position)?.label}</p>}
        <button type="button" disabled={!section || !section.positions.some(item => item.key === position) || (kind === "paragraph" && !text.trim()) || (kind === "picture" && !picture)}
          onClick={() => onInsert({ section: sectionKey, position, kind, text, cells, image_base64: picture })}>
          {disabled ? "Working…" : `Insert ${kind}`}
        </button>
      </fieldset>
      <p className="muted" role="status">{reading ? "Reading picture…" : notice}</p>
      {!sections.length && <button type="button" className="secondary" disabled={disabled} onClick={() => setRetry(value => value + 1)}>Retry positions</button>}
    </details>
  );
}

"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

type Candidate = { paragraphId: string; text: string; level: number; selected: boolean };
export type SectionHeadingReview = { review: () => Promise<boolean> };
const reasons: Record<string, string> = {
  outside: "The editable section could not be found. Reload the editor before saving.",
  style: "This document does not provide that heading style. Choose another level.",
  conflict: "A paragraph changed during review. Cancel and click Save to check it again.",
  busy: "The editor is processing another action. Cancel and retry Save shortly.",
};

export const SectionHeadingEditor = forwardRef<SectionHeadingReview, {
  sessionId: string;
  parentLevel: number;
  parentTitle: string;
  onEditingChange: (editing: boolean) => void;
}>(function SectionHeadingEditor({ sessionId, parentLevel, parentTitle, onEditingChange }, ref) {
  const bridge = useRef<Window | null>(null);
  const capable = useRef(false);
  const pending = useRef<{ id: string; resolve: (data: any) => void; timer: ReturnType<typeof setTimeout> } | null>(null);
  const completion = useRef<((proceed: boolean) => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    onEditingChange(busy || items !== null);
    return () => onEditingChange(false);
  }, [busy, items, onEditingChange]);

  useEffect(() => {
    setItems(null); setBusy(false); setNotice("");
    function receive(event: MessageEvent) {
      const data = event.data;
      if (event.origin !== window.location.origin || !data || data.sessionId !== sessionId) return;
      if (data.type === "idms-fields-ready" && event.source) {
        bridge.current = event.source as Window;
        capable.current = data.subsections === true;
      } else if (event.source === bridge.current && data.type === "idms-section-headings-result" && pending.current && pending.current.id === data.requestId) {
        clearTimeout(pending.current.timer);
        const resolve = pending.current.resolve;
        pending.current = null;
        resolve(data);
      }
    }
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      if (pending.current) {
        clearTimeout(pending.current.timer);
        pending.current.resolve({ ok: false });
      }
      pending.current = null; bridge.current = null; capable.current = false;
      completion.current?.(false); completion.current = null;
    };
  }, [sessionId]);

  function request(type: string, extra: object = {}): Promise<any> {
    return new Promise(resolve => {
      if (!bridge.current || pending.current) { resolve({ ok: false }); return; }
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
      const timer = setTimeout(() => {
        pending.current = null;
        resolve({ ok: false, reason: "timeout" });
      }, 10000);
      pending.current = { id, resolve, timer };
      bridge.current.postMessage({ type, sessionId, requestId: id, ...extra }, window.location.origin);
    });
  }

  useImperativeHandle(ref, () => ({
    async review() {
      if (!capable.current || parentLevel >= 9) return true;
      if (completion.current || pending.current) return false;
      setBusy(true); setNotice("");
      const result = await request("idms-section-headings-scan");
      setBusy(false);
      if (!result.ok || !Array.isArray(result.items)) {
        setNotice(reasons[result.reason] || "Subsection detection did not complete. Retry Save before leaving.");
        return false;
      }
      if (!result.items.length) return true;
      if (result.items.some((item: any) => typeof item.paragraphId !== "string" || typeof item.text !== "string" || item.text.length > 500)) return false;
      setItems(result.items.map((item: any) => ({ ...item, selected: true,
        level: Math.max(parentLevel + 1, Math.min(9, Number.isInteger(item.level) ? item.level : parentLevel + 1)) })));
      return new Promise<boolean>(resolve => { completion.current = resolve; });
    },
  }));

  function finish(proceed: boolean) {
    setItems(null); setNotice("");
    completion.current?.(proceed); completion.current = null;
  }
  async function confirm() {
    if (!items || busy) return;
    let previous = parentLevel;
    for (const item of items.filter(item => item.selected)) {
      if (item.level > previous + 1) { setNotice("Choose consecutive heading levels. A nested subsection needs a preceding parent subsection."); return; }
      previous = item.level;
    }
    setBusy(true); setNotice("");
    const result = await request("idms-section-headings-apply", { items: items.map(item => ({
      paragraphId: item.paragraphId, expectedText: item.text, level: item.selected ? item.level : null,
    })) });
    setBusy(false);
    if (result.ok) finish(true);
    else setNotice(reasons[result.reason] || "The editor did not confirm the changes. Cancel and retry Save.");
  }

  return <>
    {!items && notice && <p role="status">{notice}</p>}
    {items && <div className="leave-dialog-backdrop" role="presentation">
      <section className="leave-dialog" role="dialog" aria-modal="true" aria-labelledby="subsection-review-title">
        <h2 id="subsection-review-title">Review possible subsections</h2>
        <p>These new or changed paragraphs look like subsections of <strong>{parentTitle}</strong>. Choose which should become headings, or skip these suggestions and save as written.</p>
        <div style={{ maxHeight: "45vh", overflowY: "auto" }}>
          {items.map((item, index) => <div key={item.paragraphId}>
            <label><input type="checkbox" checked={item.selected} disabled={busy} onChange={e => setItems(items.map((value, i) => i === index ? { ...value, selected: e.target.checked } : value))} /> {item.text.trim()}</label>
            <label>Heading level
              <select aria-label={`Heading level for ${item.text.trim()}`} value={item.level} disabled={busy || !item.selected} onChange={e => setItems(items.map((value, i) => i === index ? { ...value, level: Number(e.target.value) } : value))}>
                {Array.from({ length: 9 - parentLevel }, (_, i) => parentLevel + i + 1).map(value =>
                  <option key={value} value={value}>{value === parentLevel + 1 ? "Direct subsection" : `Nested subsection — heading level ${value}`}</option>)}
              </select>
            </label>
          </div>)}
        </div>
        <p>Checked items receive subsection numbering and appear in the standard table of contents. Existing child numbers adjust where needed. Unchecked items remain body text.</p>
        {notice && <p role="status">{notice}</p>}
        <div className="leave-dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => finish(true)}>Skip suggestions and save</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => finish(false)}>Keep editing</button>
          <button type="button" autoFocus disabled={busy} onClick={() => void confirm()}>{busy ? "Applying…" : "Apply suggestions and save"}</button>
        </div>
      </section>
    </div>}
  </>;
});

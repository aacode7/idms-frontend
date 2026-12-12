"use client";

import { useEffect, useRef, useState } from "react";

export type DocumentField = {
  index: number;
  tag: string;
  part: string;
  label: string;
  value: string;
  original_value?: string | null;
  changed: boolean;
};

export function FieldNavigator({ items, sessionId, autoLocate = true, editable = false, onEditingChange }: {
  items: DocumentField[];
  sessionId: string;
  autoLocate?: boolean;
  editable?: boolean;
  onEditingChange?: (blocked: boolean) => void;
}) {
  const bridge = useRef<Window | null>(null);
  const pending = useRef<{ id: string; tag: string; update: boolean; timer: ReturnType<typeof setTimeout>;
    message?: object; retries?: number; retryTimer?: ReturnType<typeof setTimeout> } | null>(null);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [canUpdate, setCanUpdate] = useState(false);
  const [value, setValue] = useState("");
  const [loadedValue, setLoadedValue] = useState("");
  const [notice, setNotice] = useState("Loading field navigation…");
  const [observed, setObserved] = useState<Record<string, string>>({});
  const lastEditorInput = useRef(0);
  const [editorInputSequence, setEditorInputSequence] = useState(0);
  const displayed = items.map(item => ({ ...item, changed:
    observed[item.tag] !== undefined && item.original_value != null
      ? observed[item.tag] !== item.original_value : item.changed }));
  const changedCount = displayed.filter(item => item.changed).length;
  const visible = changedOnly ? displayed.filter(item => item.changed) : displayed;
  const position = visible.findIndex(item => item.tag === active);
  const dirty = !!active && value !== loadedValue;
  const invalid = !value.trim() || Array.from(value).length > 128 || /[<>\r\n\t]/.test(value);
  const activeRef = useRef(active);
  const dirtyRef = useRef(dirty);
  activeRef.current = active;
  dirtyRef.current = dirty;

  useEffect(() => { setObserved({}); }, [sessionId]);

  useEffect(() => {
    onEditingChange?.(editable && (dirty || busy));
    return () => onEditingChange?.(false);
  }, [editable, dirty, busy, onEditingChange]);

  function request(tag: string, type: string, target = bridge.current) {
    if (!target || pending.current || !items.some(item => item.tag === tag)) return;
    // randomUUID is unavailable on the public plain-HTTP origin. getRandomValues
    // also works there, as it does for the editor's existing TOC requests.
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
    const update = type === "idms-field-update";
    const message = { type, sessionId, requestId: id, tag,
      ...(update ? { value, expectedValue: loadedValue } : {}) };
    const timer = setTimeout(() => {
      clearTimeout(pending.current?.retryTimer);
      pending.current = null;
      setBusy(false);
      setNotice(update ? "The field update was not confirmed. Reload its value before retrying." : "Could not locate the field. Select it again to retry.");
    }, 10000);
    pending.current = { id, tag, update, timer, message, retries: 0 };
    setBusy(true);
    target.postMessage(message, window.location.origin);
  }
  function locate(tag: string, target = bridge.current) { request(tag, "idms-field-select", target); }

  function refreshFields() {
    if (!bridge.current || pending.current) return;
    lastEditorInput.current = 0;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
    const timer = setTimeout(() => { pending.current = null; setBusy(false); }, 10000);
    pending.current = { id, tag: "", update: false, timer };
    setBusy(true);
    bridge.current.postMessage({ type: "idms-fields-read", sessionId, requestId: id }, window.location.origin);
  }

  useEffect(() => {
    let located = false;
    setReady(false);
    setActive("");
    setBusy(false);
    setCanUpdate(false);
    setValue("");
    setLoadedValue("");
    setNotice("Loading field navigation…");
    function receive(event: MessageEvent) {
      const data = event.data;
      const request = pending.current;
      if (event.origin !== window.location.origin || !data || data.sessionId !== sessionId) return;
      if (data.type === "idms-fields-ready" && event.source) {
        bridge.current = event.source as Window;
        setReady(true);
        setCanUpdate(data.editable === true);
        setNotice("Choose a field to jump to its position.");
        const first = items.find(item => item.changed);
        if (!located && autoLocate && first) {
          located = true;
          locate(first.tag, event.source as Window);
        }
      } else if (data.type === "idms-editor-input" && event.source === bridge.current) {
        lastEditorInput.current = Date.now();
        setEditorInputSequence(sequence => sequence + 1);
      } else if (data.type === "idms-fields-result" && event.source === bridge.current &&
                 request && request.tag === "" && data.requestId === request.id) {
        clearTimeout(request.timer);
        pending.current = null;
        setBusy(false);
        if (data.reason === "busy") return;
        const values: Record<string, string> = {};
        for (const item of items) if (typeof data.values?.[item.tag] === "string") values[item.tag] = data.values[item.tag];
        setObserved(values);
        const selected = activeRef.current ? values[activeRef.current] : undefined;
        if (typeof selected === "string" && !dirtyRef.current) {
          setValue(selected);
          setLoadedValue(selected);
        }
      } else if (data.type === "idms-field-result" && event.source === bridge.current &&
                 request && data.requestId === request.id && data.tag === request.tag) {
        // Busy means the plugin has not executed this request. Retry only that
        // explicit response, retaining the original value/conflict guard.
        if (data.reason === "busy" && request.message && (request.retries ?? 0) < 10) {
          request.retries = (request.retries ?? 0) + 1;
          clearTimeout(request.retryTimer);
          request.retryTimer = setTimeout(() => {
            if (pending.current === request) bridge.current?.postMessage(request.message, window.location.origin);
          }, 100);
          return;
        }
        clearTimeout(request.retryTimer);
        clearTimeout(request.timer);
        pending.current = null;
        setBusy(false);
        if (data.ok === true) {
          setActive(data.tag);
          const item = items.find(field => field.tag === data.tag);
          const current = typeof data.value === "string" ? data.value : item?.value ?? "";
          setObserved(previous => previous[data.tag] === current ? previous : { ...previous, [data.tag]: current });
          setValue(current);
          setLoadedValue(current);
          const changed = item?.original_value != null ? current !== item.original_value : item?.changed;
          setNotice(request.update ? "Value applied to the document. Save to create a version." : changed ? `Changed field: ${item?.label ?? ""}` : `Field: ${item?.label ?? ""}`);
        } else if (data.reason === "busy") {
          setNotice("The editor is finishing another action. Try this field again shortly.");
        } else if (data.reason === "conflict") {
          setNotice("This field changed inside the document. Reload its value before applying your edit.");
        } else setNotice(request.update ? "The editor did not confirm the update. Reload the value and retry." : "The editor could not locate this field. Select it again to retry.");
      }
    }
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      if (pending.current) { clearTimeout(pending.current.timer); clearTimeout(pending.current.retryTimer); }
      pending.current = null;
      bridge.current = null;
      lastEditorInput.current = 0;
    };
  }, [items, sessionId, autoLocate]);

  // Wait for typing to pause before reading, with polling as a fallback for
  // changes that do not produce keyboard or clipboard events.
  useEffect(() => {
    if (!ready || busy || dirty) return;
    const delay = lastEditorInput.current
      ? Math.max(0, 400 - (Date.now() - lastEditorInput.current)) : 5000;
    const timer = setTimeout(refreshFields, delay);
    return () => clearTimeout(timer);
  }, [ready, busy, dirty, sessionId, editorInputSequence]);

  if (!items.length) return null;
  return (
    <section className="editor-field-navigation" aria-label="Document field navigation">
      <div className="editor-field-legend">
        <span><i className="field-swatch changed" aria-hidden="true" />Changed from original ({changedCount})</span>
      </div>
      <label>
        <input type="checkbox" checked={changedOnly} disabled={!changedCount || busy || dirty}
          onChange={event => setChangedOnly(event.target.checked)} />
        Changed fields only
      </label>
      <select aria-label="Go to field" value={visible.some(item => item.tag === active) ? active : ""}
        disabled={!ready || busy || dirty} onChange={event => locate(event.target.value)}>
        <option value="" disabled>Choose a field</option>
        {visible.map(item => <option key={item.tag} value={item.tag}>
          {item.index + 1}. {item.label}{item.changed ? " — changed" : ""}
        </option>)}
      </select>
      <button type="button" className="secondary" disabled={!ready || busy || dirty || position <= 0}
        onClick={() => locate(visible[position - 1].tag)} aria-label="Previous field">←</button>
      <button type="button" className="secondary" disabled={!ready || busy || dirty || position >= visible.length - 1}
        onClick={() => locate(visible[position + 1].tag)} aria-label="Next field">→</button>
      <span className="muted" role="status">{busy ? "Updating field selection or value…" : notice}</span>
      {editable && canUpdate && active && (
        <div className="editor-field-value">
          <label>Field value
            <input value={value} maxLength={128} disabled={busy}
              onChange={event => setValue(event.target.value)} aria-describedby="field-value-help" />
          </label>
          <button type="button" disabled={busy || !dirty || invalid}
            onClick={() => request(active, "idms-field-update")}>Apply value</button>
          <button type="button" className="secondary" disabled={busy}
            onClick={() => request(active, "idms-field-read")}>Reload value</button>
          <span id="field-value-help" className="muted">
            {dirty && invalid ? "Enter 1–128 characters without brackets, tabs or line breaks." : "Enter only the value inside < >. Apply value, then Save the document."}
          </span>
        </div>
      )}
    </section>
  );
}

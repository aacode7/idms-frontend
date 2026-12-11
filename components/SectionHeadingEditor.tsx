"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

type Candidate = {
  paragraphId: string;
  text: string;
  level: number;
  selected: boolean;
  lineIndex?: number;
  expectedParagraphText?: string;
};
export type SectionHeadingReview = {
  review: (nextAction?: "save" | "search") => Promise<boolean>;
};
const reasons: Record<string, string> = {
  outside:
    "The editable section could not be found. Reload the editor before saving.",
  style:
    "This document does not provide that heading style. Choose another level.",
  conflict:
    "A paragraph changed during review. Cancel and click Save to check it again.",
  busy: "The editor is processing another action. Cancel and retry Save shortly.",
};

function previewTitles(
  items: Candidate[],
  parentTitle: string,
  parentLevel: number,
): string[] {
  const prefix = /^\s*([0-9]+(?:\.[0-9]+)*)[.)]?(?:\s|$)/.exec(parentTitle);
  const parentNumber = prefix?.[1].split(".");
  const sibling = parentLevel >= 4;
  const branchLevel = sibling ? parentLevel - 1 : parentLevel;
  const counters: number[] = [];
  if (sibling && parentNumber) counters[parentLevel] = Number(parentNumber[parentLevel - 1]);
  let previous = parentLevel;
  return items.map((item) => {
    if (!item.selected) return item.text.trim();
    // A pasted/native list label and a manually typed prefix may both exist.
    const title = item.text
      .trim()
      .replace(/^(?:[0-9]+(?:\.[0-9]+)*[.)]?\s+)+/, "");
    const valid = item.level <= previous + 1;
    previous = item.level;
    if (!parentNumber || parentNumber.length !== parentLevel || !valid)
      return title;
    counters[item.level] = (counters[item.level] || 0) + 1;
    counters.length = item.level + 1;
    const children = Array.from(
      { length: item.level - branchLevel },
      (_, i) => counters[branchLevel + i + 1],
    );
    if (children.some((value) => !value)) return title;
    return `${[...parentNumber.slice(0, branchLevel), ...children].join(".")} ${title}`;
  });
}

export const SectionHeadingEditor = forwardRef<
  SectionHeadingReview,
  {
    sessionId: string;
    parentLevel: number;
    parentTitle: string;
    onEditingChange: (editing: boolean) => void;
    enabled?: boolean;
  }
>(function SectionHeadingEditor(
  { sessionId, parentLevel, parentTitle, onEditingChange, enabled = true },
  ref,
) {
  const bridge = useRef<Window | null>(null);
  const capable = useRef(false);
  const pending = useRef<{
    id: string;
    resolve: (data: any) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const completion = useRef<((proceed: boolean) => void) | null>(null);
  const revision = useRef(0);
  const generation = useRef(0);
  const applying = useRef(false);
  const scanFlight = useRef<Promise<any> | null>(null);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [notice, setNotice] = useState("");
  const [nextAction, setNextAction] = useState<"save" | "search">("save");

  useEffect(() => {
    onEditingChange(busy || items !== null);
    return () => onEditingChange(false);
  }, [busy, items, onEditingChange]);

  useEffect(() => {
    generation.current++;
    setItems(null);
    setBusy(false);
    setNotice("");
    function receive(event: MessageEvent) {
      const data = event.data;
      if (
        event.origin !== window.location.origin ||
        !data ||
        data.sessionId !== sessionId
      )
        return;
      if (data.type === "idms-fields-ready" && event.source) {
        bridge.current = event.source as Window;
        capable.current = data.subsections === true;
      } else if (
        event.source === bridge.current &&
        data.type === "idms-editor-input"
      ) {
        revision.current++;
        // A modal must never keep a snapshot from before a deletion or undo.
        if (completion.current && !applying.current) finish(false);
      } else if (
        event.source === bridge.current &&
        data.type === "idms-section-headings-result" &&
        pending.current &&
        pending.current.id === data.requestId
      ) {
        clearTimeout(pending.current.timer);
        const resolve = pending.current.resolve;
        pending.current = null;
        resolve(data);
      }
    }
    window.addEventListener("message", receive);
    return () => {
      generation.current++;
      scanFlight.current = null;
      window.removeEventListener("message", receive);
      if (pending.current) {
        clearTimeout(pending.current.timer);
        pending.current.resolve({ ok: false });
      }
      pending.current = null;
      bridge.current = null;
      capable.current = false;
      completion.current?.(false);
      completion.current = null;
    };
  }, [sessionId]);

  function request(type: string, extra: object = {}): Promise<any> {
    return new Promise((resolve) => {
      if (!bridge.current || pending.current) {
        resolve({ ok: false });
        return;
      }
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const timer = setTimeout(() => {
        pending.current = null;
        resolve({ ok: false, reason: "timeout" });
      }, 10000);
      pending.current = { id, resolve, timer };
      bridge.current.postMessage(
        { type, sessionId, requestId: id, ...extra },
        window.location.origin,
      );
    });
  }

  async function scanCurrent(): Promise<any> {
    if (scanFlight.current) return scanFlight.current;
    const token = generation.current;
    const task = (async () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        if (token !== generation.current) return { ok: false };
        if (pending.current) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          continue;
        }
        const before = revision.current;
        const result = await request("idms-section-headings-scan");
        if (token !== generation.current) return { ok: false };
        if (before !== revision.current || result.reason === "busy") {
          await new Promise((resolve) => setTimeout(resolve, 100));
          continue;
        }
        return result;
      }
      return { ok: false, reason: "busy" };
    })();
    scanFlight.current = task;
    try {
      return await task;
    } finally {
      if (scanFlight.current === task) scanFlight.current = null;
    }
  }

  async function review(next: "save" | "search" = "save"): Promise<boolean> {
    if (!enabled) return false;
    if (!capable.current) {
      setNotice(
        "Subsection detection is not ready. Wait for the editor tools and retry Save.",
      );
      return false;
    }
    if (completion.current) return false;
    setNextAction(next);
    const token = generation.current;
    setBusy(true);
    setNotice("");
    const result = await scanCurrent();
    if (token !== generation.current) return false;
    setBusy(false);
    if (!result.ok || !Array.isArray(result.items)) {
      setNotice(
        reasons[result.reason] ||
          "Subsection detection did not complete. Retry Save before leaving.",
      );
      return false;
    }
    if (!result.items.length) return true;
    if (parentLevel > 4) {
      setNotice("Select a heading at level 4 or above to add headings. New headings stop at level 4.");
      return false;
    }
    if (
      result.items.some(
        (item: any) =>
          typeof item.paragraphId !== "string" ||
          typeof item.text !== "string" ||
          item.text.length > 500,
      )
    )
      return false;
    let previousLevel = parentLevel;
    setItems(result.items.map((item: any) => {
      const level = Math.max(
        parentLevel >= 4 ? parentLevel : parentLevel + 1,
        Math.min(4, previousLevel + 1, Number.isInteger(item.level) ? item.level : parentLevel + 1),
      );
      previousLevel = level;
      return {...item, selected: true, level};
    }));
    return new Promise<boolean>((resolve) => {
      completion.current = resolve;
    });
  }
  useImperativeHandle(ref, () => ({ review }));

  function finish(proceed: boolean) {
    setItems(null);
    setNotice("");
    completion.current?.(proceed);
    completion.current = null;
  }
  async function confirm(skip = false) {
    if (!items || busy) return;
    let previous = parentLevel;
    for (const item of items.filter((item) => !skip && item.selected)) {
      if (item.level > previous + 1) {
        setNotice(
          "Choose consecutive heading levels. A nested subsection needs a preceding parent subsection.",
        );
        return;
      }
      previous = item.level;
    }
    setBusy(true);
    setNotice("");
    applying.current = true;
    const token = generation.current;
    const result = await request("idms-section-headings-apply", {
      items: items.map((item) => ({
        paragraphId: item.paragraphId,
        expectedText: item.text,
        level: !skip && item.selected ? item.level : null,
        ...(item.lineIndex === undefined
          ? {}
          : {
              lineIndex: item.lineIndex,
              expectedParagraphText: item.expectedParagraphText,
            }),
      })),
    });
    setBusy(false);
    applying.current = false;
    if (token !== generation.current) return;
    if (result.ok) finish(true);
    else
      setNotice(
        reasons[result.reason] ||
          "The editor did not confirm the changes. Cancel and retry Save.",
      );
  }

  const titles = items ? previewTitles(items, parentTitle, parentLevel) : [];
  return (
    <>
      {!items && notice && <p role="status">{notice}</p>}
      {items && (
        <div className="leave-dialog-backdrop" role="presentation">
          <section
            className="leave-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="subsection-review-title"
          >
            <h2 id="subsection-review-title">Review possible subsections</h2>
            {nextAction === "search" && (
              <p>
                Search and replace needs a saved version. Review these headings
                once, then IDMS will save your changes and open search.
              </p>
            )}
            <p>
              {parentLevel >= 4 ? "Choose sibling headings to add after " : "Choose the subsections to add under "}<strong>{parentTitle}</strong>
              . The preview shows their saved numbering; typed numbers are
              replaced.
            </p>
            <div style={{ maxHeight: "45vh", overflowY: "auto" }}>
              {items.map((item, index) => (
                <div
                  key={`${item.paragraphId}:${item.lineIndex ?? "paragraph"}`}
                >
                  <label>
                    <input
                      type="checkbox"
                      checked={item.selected}
                      disabled={busy}
                      onChange={(e) =>
                        setItems(
                          items.map((value, i) =>
                            i === index
                              ? { ...value, selected: e.target.checked }
                              : value,
                          ),
                        )
                      }
                    />{" "}
                    {titles[index]}
                  </label>
                  <label>
                    Heading level
                    <select
                      aria-label={`Heading level for ${titles[index]}`}
                      value={item.level}
                      disabled={busy || !item.selected}
                      onChange={(e) =>
                        setItems(
                          items.map((value, i) =>
                            i === index
                              ? { ...value, level: Number(e.target.value) }
                              : value,
                          ),
                        )
                      }
                    >
                      {Array.from(
                        { length: parentLevel >= 4 ? 1 : 4 - parentLevel },
                        (_, i) => parentLevel >= 4 ? parentLevel : parentLevel + i + 1,
                      ).map((value) => (
                        <option key={value} value={value}>
                          {parentLevel >= 4 ? "Sibling heading" : value === parentLevel + 1
                            ? "Direct subsection"
                            : `Nested subsection — heading level ${value}`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ))}
            </div>
            <p>
              Checked items receive subsection numbering and appear in the
              standard table of contents. Children stop at level 4; further headings continue as siblings. Existing numbers adjust where
              needed. Unchecked items remain body text.
            </p>
            {notice && <p role="status">{notice}</p>}
            <div className="leave-dialog-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void confirm(true)}
              >
                {nextAction === "search"
                  ? "Skip suggestions, save and open search"
                  : "Skip suggestions and save"}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => finish(false)}
              >
                Keep editing
              </button>
              <button
                type="button"
                autoFocus
                disabled={busy}
                onClick={() => void confirm()}
              >
                {busy
                  ? "Applying…"
                  : nextAction === "search"
                    ? "Apply, save and open search"
                    : "Apply suggestions and save"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
});

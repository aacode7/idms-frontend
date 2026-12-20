"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { documentHref, search } from "../../lib/api/search";
import type { SearchResults } from "../../types/search";
import { DashboardIcon } from "../dashboard-icon";
import { Highlight } from "./highlight";

type Option = { key: string; href: string };

/**
 * The search box in the top bar (FRS 3.2): projects by name, documents by name,
 * Yokogawa number or Purchaser number, among those the person can open. The top
 * matches show as you type; Enter opens the /search page with every result.
 */
export function GlobalSearch() {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) {
      setResults(null);
      setState("idle");
      return;
    }
    const controller = new AbortController();
    setState("loading");
    const timer = window.setTimeout(() => {
      search(term, 5, controller.signal)
        .then((found) => {
          setResults(found);
          setState("idle");
          setActive(-1);
        })
        .catch((failure: unknown) => {
          if ((failure as { name?: string })?.name !== "AbortError") setState("error");
        });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [term]);

  // Close when focus or a click goes elsewhere.
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  const allHref = `/search?q=${encodeURIComponent(term)}`;
  const options: Option[] = results
    ? [
        ...results.projects.map((project) => ({ key: `p-${project.id}`, href: `/projects/${project.id}` })),
        ...results.documents.map((document) => ({ key: `d-${document.id}`, href: documentHref(document) })),
        { key: "all", href: allHref },
      ]
    : [];
  const showList = open && term.length >= 2;

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault(); // a search field would clear its text
      setOpen(false);
      setActive(-1);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!options.length) return;
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      // -1 is the text box itself; wrap around at both ends.
      setActive((current) => {
        const next = current + step;
        if (next < -1) return options.length - 1;
        return next >= options.length ? -1 : next;
      });
      return;
    }
    if (event.key === "Enter" && term.length >= 2) {
      event.preventDefault();
      const chosen = active >= 0 && active < options.length ? options[active] : null;
      window.location.assign(chosen ? chosen.href : allHref);
    }
  }

  const optionId = (key: string) => `${listId}-${key}`;
  const activeKey = active >= 0 && active < options.length ? options[active].key : undefined;
  const isActive = (key: string) => key === activeKey;

  return (
    <div className="global-search" ref={box}>
      <label>
        <DashboardIcon name="search" />
        <input
          type="search"
          role="combobox"
          aria-label="Search projects and documents"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeKey ? optionId(activeKey) : undefined}
          placeholder="Search projects, documents, numbers…"
          value={query}
          maxLength={100}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
      </label>
      {showList && (
        <div className="global-search-panel" id={listId} role="listbox" aria-label="Search results">
          {state === "loading" && !results && <p className="global-search-note">Searching…</p>}
          {state === "error" && <p className="global-search-note">Search is unavailable. Try again.</p>}
          {results && results.projects.length === 0 && results.documents.length === 0 && (
            <p className="global-search-note">No projects or documents match “{term}”.</p>
          )}
          {results && results.projects.length > 0 && (
            <div role="group" aria-label="Workspaces">
              <p className="global-search-heading">Workspaces</p>
              {results.projects.map((project) => {
                const key = `p-${project.id}`;
                return (
                  <a
                    key={key}
                    id={optionId(key)}
                    role="option"
                    aria-selected={isActive(key)}
                    className="global-search-option"
                    href={`/projects/${project.id}`}
                  >
                    <strong>
                      <Highlight text={project.name} query={term} />
                    </strong>
                    <small>
                      {project.document_count} document{project.document_count === 1 ? "" : "s"}
                    </small>
                  </a>
                );
              })}
            </div>
          )}
          {results && results.documents.length > 0 && (
            <div role="group" aria-label="Documents">
              <p className="global-search-heading">Documents</p>
              {results.documents.map((document) => {
                const key = `d-${document.id}`;
                return (
                  <a
                    key={key}
                    id={optionId(key)}
                    role="option"
                    aria-selected={isActive(key)}
                    className="global-search-option"
                    href={documentHref(document)}
                  >
                    <strong>
                      <Highlight text={document.filename} query={document.matched === "name" ? term : ""} />
                    </strong>
                    <small>
                      {document.project_name}
                      {document.matched === "yokogawa_number" && document.yokogawa_number && (
                        <>
                          {" · Yokogawa no. "}
                          <Highlight text={document.yokogawa_number} query={term} />
                        </>
                      )}
                      {document.matched === "purchaser_number" && document.purchaser_number && (
                        <>
                          {" · Purchaser no. "}
                          <Highlight text={document.purchaser_number} query={term} />
                        </>
                      )}
                    </small>
                  </a>
                );
              })}
            </div>
          )}
          {results && (
            <a
              id={optionId("all")}
              role="option"
              aria-selected={isActive("all")}
              className="global-search-all"
              href={allHref}
            >
              See all results for “{term}”
              {results.project_total + results.document_total > 0 &&
                ` (${results.project_total + results.document_total})`}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

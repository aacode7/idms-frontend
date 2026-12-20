"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { documentHref, search } from "../../lib/api/search";
import type { SearchResults } from "../../types/search";
import { errorText } from "../admin/page-frame";
import { AppBar } from "../app-bar";
import { BackLink } from "../back-link";
import { DashboardIcon } from "../dashboard-icon";
import { Highlight } from "./highlight";

const LIMIT = 50;

/** All results of a global search (FRS 3.2), opened from the top-bar box. */
export function SearchPage() {
  const router = useRouter();
  const params = useSearchParams();
  const query = (params.get("q") ?? "").trim();
  const [draft, setDraft] = useState(query);
  const [results, setResults] = useState<SearchResults | null>(null);
  const [error, setError] = useState("");

  useEffect(() => setDraft(query), [query]);

  useEffect(() => {
    setResults(null);
    setError("");
    if (query.length < 2) return;
    const controller = new AbortController();
    search(query, LIMIT, controller.signal)
      .then(setResults)
      .catch((failure: unknown) => {
        if ((failure as { name?: string })?.name !== "AbortError")
          setError(errorText(failure, "Search is unavailable. Try again."));
      });
    return () => controller.abort();
  }, [query]);

  function submit(event: FormEvent) {
    event.preventDefault();
    router.replace(`/search?q=${encodeURIComponent(draft.trim())}`, { scroll: false });
  }

  const nothing = results && results.projects.length === 0 && results.documents.length === 0;
  return (
    <main className="home search-page">
      <AppBar />
      <div className="search-page-body">
        <BackLink href="/dashboard">Back to dashboard</BackLink>
        <header className="search-page-head">
          <h1>Search</h1>
          <p>Workspaces by name, documents by name, Yokogawa number or Purchaser number.</p>
        </header>
        <form className="search-page-form" role="search" onSubmit={submit}>
          <label>
            <DashboardIcon name="search" />
            <input
              type="search"
              aria-label="Search projects and documents"
              placeholder="Name, Yokogawa number or Purchaser number"
              value={draft}
              maxLength={100}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button type="submit" disabled={draft.trim().length < 2}>
            Search
          </button>
        </form>

        {query.length > 0 && query.length < 2 && <p className="muted">Type at least 2 characters.</p>}
        {error && (
          <p className="feedback error" role="alert">
            {error}
          </p>
        )}
        {query.length >= 2 && !results && !error && <p className="muted">Searching…</p>}
        {nothing && <p className="empty">No workspaces or documents you can open match “{query}”.</p>}

        {results && results.projects.length > 0 && (
          <section className="search-page-section" aria-labelledby="search-projects">
            <h2 id="search-projects">
              Workspaces <span>{shownOf(results.projects.length, results.project_total)}</span>
            </h2>
            <ul>
              {results.projects.map((project) => (
                <li key={project.id}>
                  <a href={`/projects/${project.id}`}>
                    <strong>
                      <Highlight text={project.name} query={query} />
                    </strong>
                    <small>
                      {project.document_count} document{project.document_count === 1 ? "" : "s"}
                      {project.description ? ` · ${project.description}` : ""}
                    </small>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {results && results.documents.length > 0 && (
          <section className="search-page-section" aria-labelledby="search-documents">
            <h2 id="search-documents">
              Documents <span>{shownOf(results.documents.length, results.document_total)}</span>
            </h2>
            <table className="search-page-table">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Workspace</th>
                  <th scope="col">Yokogawa no.</th>
                  <th scope="col">Purchaser no.</th>
                </tr>
              </thead>
              <tbody>
                {results.documents.map((document) => (
                  <tr key={document.id}>
                    <td>
                      <a href={documentHref(document)}>
                        <Highlight text={document.filename} query={document.matched === "name" ? query : ""} />
                      </a>
                    </td>
                    <td>
                      <a href={`/projects/${document.project_id}`}>{document.project_name}</a>
                    </td>
                    <td>
                      {document.yokogawa_number ? (
                        <Highlight
                          text={document.yokogawa_number}
                          query={document.matched === "yokogawa_number" ? query : ""}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {document.purchaser_number ? (
                        <Highlight
                          text={document.purchaser_number}
                          query={document.matched === "purchaser_number" ? query : ""}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </main>
  );
}

function shownOf(shown: number, total: number) {
  return shown < total ? `first ${shown} of ${total}` : `${total}`;
}

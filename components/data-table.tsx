"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * The one list table (FRS 3.2: all list screens behave the same): sort by a column,
 * search and filters, and choose columns. The chosen columns and sort are kept per list
 * in this browser (localStorage).
 *
 * Client mode sorts and filters the rows it is given. Paged lists use server mode: pass
 * `sort` and `onSort`, and the parent asks the server for that order (useTableSort).
 */
export type SortState = { key: string; order: "asc" | "desc" };

export type Column<T> = {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  /** Client mode: the value to sort by (null sorts last). Omit for a column that does not sort. */
  sortValue?: (row: T) => string | number | null | undefined;
  /** Server mode: whether the server can sort by this column (its key is sent). */
  serverSortable?: boolean;
  /** First click sorts this way (default "asc"). */
  firstOrder?: "asc" | "desc";
  /** Text the search box looks in. */
  searchText?: (row: T) => string | null | undefined;
  /** A drop-down filter on this column's value. */
  filter?: { value: (row: T) => string; options: { value: string; label: string }[] };
  /** Hidden until the person shows it. */
  defaultHidden?: boolean;
  /** Always shown (not in the Columns menu). */
  required?: boolean;
  /** Header text is for screen readers only (e.g. an actions column). */
  srOnlyLabel?: boolean;
  /** Shown instead of the label (e.g. a "select all" box). */
  header?: ReactNode;
  className?: string;
};

/** Rows drawn at first, and added each time the end comes near: drawing 1,000 on every key press is slow. */
const ROWS_AT_ONCE = 100;

type Stored = { columns?: Record<string, boolean>; sort?: SortState | null };

const storageKey = (id: string) => `idms.table.${id}`;

function readStored(id: string): Stored {
  try {
    const raw = window.localStorage.getItem(storageKey(id));
    const value = raw ? (JSON.parse(raw) as Stored) : {};
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function writeStored(id: string, change: Partial<Stored>) {
  try {
    const next = { ...readStored(id), ...change };
    window.localStorage.setItem(storageKey(id), JSON.stringify(next));
  } catch {
    // Private mode or full storage: the choice lasts until the page closes.
  }
}

/**
 * The sort of one list, kept in this browser. `ready` turns true once the saved sort is
 * read (after mount), so a paged list can wait before its first request.
 */
export function useTableSort(id: string, fallback: SortState | null = null) {
  const [sort, setSort] = useState<SortState | null>(fallback);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const saved = readStored(id).sort;
    if (saved && typeof saved.key === "string" && (saved.order === "asc" || saved.order === "desc")) setSort(saved);
    setReady(true);
  }, [id]);
  const change = (next: SortState | null) => {
    setSort(next);
    writeStored(id, { sort: next });
  };
  return { sort, setSort: change, ready };
}

function compare(a: string | number | null | undefined, b: string | number | null | undefined) {
  const emptyA = a === null || a === undefined || a === "";
  const emptyB = b === null || b === undefined || b === "";
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1; // empty last, both orders
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

export function DataTable<T>({
  id,
  label,
  columns,
  rows,
  rowKey,
  emptyText,
  noMatchText = "Nothing matches the search or filters.",
  searchLabel,
  searchPlaceholder = "Search",
  defaultSort = null,
  sort: serverSort,
  onSort,
  toolbar,
  footer,
  className = "",
  tableClassName = "admin-table",
  rowClassName,
  initialFilters = {},
}: {
  /** Saves this list's columns and sort under this name. */
  id: string;
  /** Accessible name of the table. */
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  emptyText: ReactNode;
  noMatchText?: ReactNode;
  searchLabel?: string;
  searchPlaceholder?: string;
  defaultSort?: SortState | null;
  /** Server mode: the current sort (null: the server's default order). */
  sort?: SortState | null;
  onSort?: (sort: SortState | null) => void;
  /** More controls at the start of the toolbar (e.g. status buttons). */
  toolbar?: ReactNode;
  /** Below the table (e.g. a pager). */
  footer?: ReactNode;
  className?: string;
  /** The look of the table itself. */
  tableClassName?: string;
  rowClassName?: (row: T) => string | undefined;
  /** Column filters chosen at the start, by column key. */
  initialFilters?: Record<string, string>;
}) {
  const server = onSort !== undefined;
  const local = useTableSort(id, defaultSort);
  const sort = server ? (serverSort ?? null) : local.sort;
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>(initialFilters);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(ROWS_AT_ONCE);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => setShown(readStored(id).columns ?? {}), [id]);

  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  const isVisible = (column: Column<T>) => column.required || (shown[column.key] ?? !column.defaultHidden);
  const visible = columns.filter(isVisible);
  const choosable = columns.filter((column) => !column.required);
  const searchable = !server && columns.some((column) => column.searchText);
  const filterable = columns.filter((column) => column.filter);

  const shownRows = useMemo(() => {
    if (server) return rows;
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let result = rows.filter((row) => {
      for (const column of filterable) {
        const wanted = filters[column.key];
        if (wanted && column.filter!.value(row) !== wanted) return false;
      }
      if (!words.length) return true;
      const text = columns
        .map((column) => column.searchText?.(row) ?? "")
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
    const column = sort ? columns.find((item) => item.key === sort.key && item.sortValue) : undefined;
    if (column && sort) {
      const direction = sort.order === "desc" ? -1 : 1;
      result = [...result].sort((a, b) => {
        const av = column.sortValue!(a);
        const bv = column.sortValue!(b);
        const emptyA = av === null || av === undefined || av === "";
        const emptyB = bv === null || bv === undefined || bv === "";
        if (emptyA || emptyB) return compare(av, bv);
        return compare(av, bv) * direction;
      });
    }
    return result;
  }, [server, rows, search, filters, sort, columns, filterable]);

  const more = shownRows.length > limit;
  useEffect(() => {
    if (!more || !end.current) return;
    const observer = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setLimit((current) => current + ROWS_AT_ONCE),
      { rootMargin: "1200px" },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [more, limit]);

  function sortBy(column: Column<T>) {
    const first = column.firstOrder ?? "asc";
    const next: SortState =
      sort?.key === column.key
        ? { key: column.key, order: sort.order === "asc" ? "desc" : "asc" }
        : { key: column.key, order: first };
    if (server) onSort!(next);
    else local.setSort(next);
  }

  function toggleColumn(column: Column<T>) {
    const next = { ...shown, [column.key]: !isVisible(column) };
    setShown(next);
    writeStored(id, { columns: next });
  }

  function resetView() {
    setShown({});
    writeStored(id, { columns: {}, sort: null });
    if (server) onSort!(null);
    else local.setSort(defaultSort);
    setMenuOpen(false);
  }

  const sortable = (column: Column<T>) => (server ? column.serverSortable : Boolean(column.sortValue));
  const filtersActive = search.trim() !== "" || Object.values(filters).some(Boolean);

  return (
    <div className={`data-table ${className}`}>
      <div className="data-table-toolbar">
        {toolbar}
        {searchable && (
          <input
            type="search"
            className="data-table-search"
            aria-label={searchLabel ?? `Search ${label.toLowerCase()}`}
            placeholder={searchPlaceholder}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        )}
        {!server &&
          filterable.map((column) => (
            <select
              key={column.key}
              className="data-table-filter"
              aria-label={`Filter by ${column.label.toLowerCase()}`}
              value={filters[column.key] ?? ""}
              onChange={(event) => setFilters((current) => ({ ...current, [column.key]: event.target.value }))}
            >
              <option value="">{`${column.label}: all`}</option>
              {column.filter!.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ))}
        {choosable.length > 0 && (
          <div className="data-table-columns" ref={menu}>
            <button
              type="button"
              className="secondary"
              aria-haspopup="true"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              Columns
            </button>
            {menuOpen && (
              <div className="data-table-menu" role="group" aria-label="Columns to show">
                {choosable.map((column) => (
                  <label key={column.key}>
                    <input
                      type="checkbox"
                      checked={isVisible(column)}
                      onChange={() => toggleColumn(column)}
                    />
                    {column.label}
                  </label>
                ))}
                <button type="button" className="data-table-reset" onClick={resetView}>
                  Reset columns and sort
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="admin-muted">{emptyText}</p>
      ) : shownRows.length === 0 ? (
        <p className="admin-muted">
          {noMatchText}{" "}
          {filtersActive && (
            <button
              type="button"
              className="data-table-clear"
              onClick={() => {
                setSearch("");
                setFilters({});
              }}
            >
              Clear search and filters
            </button>
          )}
        </p>
      ) : (
        <div className="data-table-scroll">
          <table className={tableClassName} aria-label={label}>
            <thead>
              <tr>
                {visible.map((column) => {
                  const active = sort?.key === column.key;
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      className={column.className}
                      aria-sort={active ? (sort!.order === "asc" ? "ascending" : "descending") : undefined}
                    >
                      {column.header ? (
                        column.header
                      ) : column.srOnlyLabel ? (
                        <span className="sr-only">{column.label}</span>
                      ) : sortable(column) ? (
                        <button
                          type="button"
                          className={`data-table-sort ${active ? "is-active" : ""}`}
                          onClick={() => sortBy(column)}
                        >
                          {column.label}
                          <span aria-hidden="true" className="data-table-arrow">
                            {active ? (sort!.order === "asc" ? "▲" : "▼") : "↕"}
                          </span>
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shownRows.slice(0, limit).map((row) => (
                <tr key={rowKey(row)} className={rowClassName?.(row)}>
                  {visible.map((column) => (
                    <td key={column.key} className={column.className}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {more && <div ref={end} className="data-table-more" aria-hidden="true" />}
        </div>
      )}
      {!server && rows.length > 0 && filtersActive && shownRows.length > 0 && (
        <p className="data-table-count">
          {shownRows.length} of {rows.length}
        </p>
      )}
      {footer}
    </div>
  );
}

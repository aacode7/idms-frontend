"use client";

import { useEffect, useState, type ReactNode } from "react";
import { listCustomerTypes } from "../../lib/api/master-data";
import { useAuth } from "../../lib/auth/session";
import { useProjects } from "./audit-log";

export type ScopeFilters = { project_id?: string; customer_type_id?: string; date_from?: string; date_to?: string };

export const wrongDates = (filters: ScopeFilters) => Boolean(filters.date_from && filters.date_to && filters.date_from > filters.date_to);

/** The filters the Dashboard and the Reports share (FRS 4.1): they apply at once, and Reset clears them. */
export function FilterRow({
  filters,
  onChange,
  onReset,
  dates,
  children,
}: {
  filters: ScopeFilters;
  onChange: (patch: ScopeFilters) => void;
  /** Without it there is nothing to reset. */
  onReset?: () => void;
  /** What the two dates mean; without it there are no dates. */
  dates?: string;
  children?: ReactNode;
}) {
  const projects = useProjects();
  const { mode } = useAuth();
  const [customerTypes, setCustomerTypes] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (mode === "checking") return;
    listCustomerTypes(true)
      .then((rows) => setCustomerTypes(rows as { id: string; name: string }[]))
      .catch(() => setCustomerTypes([]));
  }, [mode]);

  return (
    <div className="rep-filters" role="group" aria-label="Filters">
      <select aria-label="Project" value={filters.project_id ?? ""} onChange={(event) => onChange({ project_id: event.target.value })}>
        <option value="">All projects</option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {customerTypes.length > 0 && (
        <select aria-label="Customer type" value={filters.customer_type_id ?? ""} onChange={(event) => onChange({ customer_type_id: event.target.value })}>
          <option value="">All customer types</option>
          {customerTypes.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      )}
      {children}
      {dates && (
        <>
          <label>
            {dates} from
            <input type="date" max={filters.date_to || undefined} value={filters.date_from ?? ""} onChange={(event) => onChange({ date_from: event.target.value })} />
          </label>
          <label>
            to
            <input aria-label={`${dates} to`} type="date" min={filters.date_from || undefined} value={filters.date_to ?? ""} onChange={(event) => onChange({ date_to: event.target.value })} />
          </label>
        </>
      )}
      {onReset && (
        <button type="button" className="secondary" onClick={onReset}>
          Reset
        </button>
      )}
    </div>
  );
}

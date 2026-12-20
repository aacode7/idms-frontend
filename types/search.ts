/** GET /search (FRS 3.2 global search). */
export type SearchProject = {
  id: string;
  name: string;
  description: string | null;
  document_count: number;
};

export type SearchDocument = {
  id: string;
  project_id: string;
  project_name: string;
  filename: string;
  role: "master_candidate" | "master" | "source" | "generated";
  yokogawa_number: string | null;
  purchaser_number: string | null;
  /** Which field matched. */
  matched: "name" | "yokogawa_number" | "purchaser_number";
};

export type SearchResults = {
  query: string;
  projects: SearchProject[];
  documents: SearchDocument[];
  project_total: number;
  document_total: number;
};

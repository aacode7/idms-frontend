type IconName =
  | "merge"
  | "create"
  | "folder"
  | "file"
  | "upload"
  | "layers"
  | "edit"
  | "arrow"
  | "search"
  | "crown"
  | "trash"
  | "eye";

const paths: Record<IconName, string> = {
  merge:
    "M6 6v12M6 6l10 6M6 18l10-6M8 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 20a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM20 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  create:
    "M14 21H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9l5 5v6M14 2v6h5M19 16v7M15.5 19.5h7",
  folder: "M3 5h6l2 3h10v12H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
  file: "M14 2H5v20h14V7l-5-5ZM14 2v6h5M8 12h8M8 16h6",
  upload: "M12 16V2M7 7l5-5 5 5M3 14v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6",
  layers: "m12 2 10 5-10 5L2 7l10-5ZM2 12l10 5 10-5M2 17l10 5 10-5",
  edit: "M12 4H4v17h17v-9M10 14l1-5 9-8 3 3-9 9-4 1Z",
  search: "M16 16l6 6M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  crown: "m3 6 5 4 4-7 4 7 5-4-2 14H5L3 6ZM5 16h14",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  arrow: "M4 12h16M14 6l6 6-6 6",
};

export function DashboardIcon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

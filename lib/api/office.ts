// Read-only ONLYOFFICE previews. The API signs the config; the page only
// loads the Document Server script and hands the config over unchanged.

export type ViewerConfig = {
  config: Record<string, unknown>;
  document_server_url: string;
  /** A signed link to the same file. */
  download_url: string;
};

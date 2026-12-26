"use client";

import { useState } from "react";
import { errorText, type ImportResult } from "../../lib/api/client";
import { exportMasterUrl, importMaster, masterKinds, type MasterKind } from "../../lib/api/master-data";

/** Says which columns the file needs before it is chosen, then what happened to each row. */
export function MasterDataImport({
  kind,
  onClose,
  onImported,
}: {
  kind: MasterKind;
  onClose: () => void;
  onImported: () => void;
}) {
  const meta = masterKinds[kind];
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);

  async function run() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      setResult(await importMaster(kind, file));
      onImported();
    } catch (failure) {
      setError(errorText(failure, "The file could not be imported. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="delete-backdrop" role="presentation">
      <section className="delete-dialog admin-dialog md-dialog md-import" role="dialog" aria-modal="true" aria-labelledby="md-import-title">
        <h2 id="md-import-title">Import {meta.title} from Excel</h2>
        {result ? (
          <>
            <div role="status" className="md-status">
              <ul className="md-counts" aria-label="Import result">
                <li>
                  <strong>{result.created}</strong> added
                </li>
                <li>
                  <strong>{result.updated ?? 0}</strong> updated
                </li>
                <li>
                  <strong>{result.unchanged ?? 0}</strong> already the same
                </li>
                <li className={result.errors.length ? "is-wrong" : undefined}>
                  <strong>{result.errors.length}</strong> not imported
                </li>
              </ul>
            </div>
            {result.errors.length > 0 && (
              <>
                <p>Correct these rows in your file and import it again. The other rows are saved.</p>
                <ul className="md-errors" aria-label="Rows not imported">
                  {result.errors.map((item, index) => (
                    <li key={index}>
                      <strong>Row {item.row}</strong> {item.error}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div>
              <button type="button" className="admin-primary" onClick={onClose} autoFocus>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <p>The first row of the file must have these column names:</p>
            <ul className="md-columns">
              {meta.columns.map((column) => (
                <li key={column.name}>
                  <strong className={column.required ? "field-required" : undefined}>{column.name}</strong>
                  <span>{column.help}</span>
                </li>
              ))}
            </ul>
            <p>
              Easiest way: <a href={exportMasterUrl(kind)}>download the current list</a>, change it in Excel and import it
              here. Entries that exist are updated, new ones are added, and nothing is deleted.
            </p>
            <input
              type="file"
              accept=".xlsx"
              aria-label="Excel file (.xlsx)"
              className="md-file"
              disabled={busy}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError("");
              }}
            />
            {error && (
              <p className="delete-error" role="alert">
                {error}
              </p>
            )}
            <div>
              <button type="button" className="secondary" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="admin-primary" disabled={busy || !file} onClick={() => void run()}>
                {busy ? "Importing…" : "Import"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

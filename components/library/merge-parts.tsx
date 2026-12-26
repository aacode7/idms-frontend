import type { MergeSource } from "../../lib/api/template-merges";

export const sourceText = (row: MergeSource) => `${row.source} ${row.template} ${row.version_label}`;

/** The template's name; with its version when two versions of one template are merged. */
export const nameOf = (sources: MergeSource[], versionId: string) => {
  const row = sources.find((source) => source.version_id === versionId);
  if (!row) return "Template";
  const twice = sources.filter((source) => source.template === row.template).length > 1;
  return twice ? `${row.template} ${row.source} ${row.version_label}` : row.template;
};

/** The colour that stands for one template on every merge screen. */
export const colourOf = (sources: { version_id: string }[], versionId: string) =>
  `mrg-c${Math.max(0, sources.findIndex((row) => row.version_id === versionId)) + 1}`;

/** The pages before the first heading have no title of their own. */
export const coverPages = "Cover pages";
export const placeText = (key: string) => key.replace(/^Front matter/, coverPages);

export function SourceTag({ sources, versionId }: { sources: MergeSource[]; versionId: string }) {
  const name = nameOf(sources, versionId);
  return (
    <span className={`mrg-tag ${colourOf(sources, versionId)}`} title={name}>
      {name}
    </span>
  );
}

const steps = ["Choose templates", "Choose what to keep", "Check and save"];

export function MergeSteps({ at }: { at: 1 | 2 | 3 }) {
  return (
    <ol className="mrg-steps" aria-label="Steps">
      {steps.map((step, index) => (
        <li
          key={step}
          className={index + 1 < at ? "mrg-done" : undefined}
          aria-current={index + 1 === at ? "step" : undefined}
        >
          <b>{index + 1 < at ? "✓" : index + 1}</b>
          {step}
        </li>
      ))}
    </ol>
  );
}

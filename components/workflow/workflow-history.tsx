import { actionLabels, stageLabels, type WorkflowTransition } from "../../types/workflow";
import { formatDays, formatWhen } from "./common";

/** Every workflow step of a document, newest first (FRS 3.7-3.9). Reasons are shown only here. */
export function WorkflowHistory({ items }: { items: WorkflowTransition[] }) {
  if (items.length === 0) {
    return <p className="admin-muted">No workflow steps yet. The document is with its Editor.</p>;
  }
  const newestFirst = [...items].reverse();
  return (
    <ol className="wf-history">
      {newestFirst.map((item) => (
        <li key={item.id}>
          <p className="wf-history-head">
            <strong>{actionLabels[item.action]}</strong>
            <span>
              {item.from_stage === item.to_stage
                ? stageLabels[item.to_stage]
                : `${stageLabels[item.from_stage]} → ${stageLabels[item.to_stage]}`}
            </span>
            <span className="wf-history-cycle">Cycle {item.cycle}</span>
          </p>
          <p className="wf-history-meta">
            {item.actor_name}
            {item.assignee_name ? ` → ${item.assignee_name}` : ""} · {formatWhen(item.occurred_at)}
            {item.action !== "open" && item.from_stage !== item.to_stage
              ? ` · after ${formatDays(item.days_in_from_stage)} in ${stageLabels[item.from_stage].toLowerCase()}`
              : ""}
          </p>
          {item.reason && <blockquote className="wf-history-reason">{item.reason}</blockquote>}
        </li>
      ))}
    </ol>
  );
}

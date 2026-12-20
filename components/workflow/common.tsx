import { ApiError } from "../../lib/auth/api";
import { formatDateTime } from "../../lib/dates";
import { stageLabels, type Stage } from "../../types/workflow";
import { errorText } from "../admin/page-frame";

const stageOrder: Stage[] = ["editing", "review", "approval", "approved", "finalized"];

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`wf-stage wf-stage-${stage}`}>{stageLabels[stage]}</span>;
}

/** The five stages as a progress line, with the current one marked. */
export function StageSteps({ stage }: { stage: Stage }) {
  const current = stageOrder.indexOf(stage);
  return (
    <ol className="wf-steps" aria-label="Workflow stages">
      {stageOrder.map((item, index) => (
        <li
          key={item}
          className={index < current ? "wf-step-done" : index === current ? "wf-step-current" : ""}
          aria-current={index === current ? "step" : undefined}
        >
          <span className="wf-step-dot" aria-hidden="true" />
          {stageLabels[item]}
        </li>
      ))}
    </ol>
  );
}

export function formatDays(days: number): string {
  if (days < 1 / 24) return "under an hour";
  if (days < 1) {
    const hours = Math.round(days * 24);
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  const whole = Math.floor(days);
  return `${whole} day${whole === 1 ? "" : "s"}`;
}

/** In the person's time zone and date format (lib/dates.ts). */
export const formatWhen = (value: string | null | undefined) => formatDateTime(value);

/** Error text for a workflow or comment action. The server's 403 and 409 messages say
 * who may act or what blocks the action, so they are shown as they are. */
export function actionError(failure: unknown, fallback: string): string {
  if (failure instanceof ApiError && (failure.status === 403 || failure.status === 409 || failure.status === 422)) {
    return failure.message;
  }
  return errorText(failure, fallback);
}

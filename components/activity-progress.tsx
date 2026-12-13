type ActivityProgressProps = {
  label: string;
  value?: number;
  compact?: boolean;
};

/** Indeterminate when the server does not report measurable overall progress. */
export function ActivityProgress({ label, value, compact = false }: ActivityProgressProps) {
  const progress = value === undefined ? undefined : Math.max(0, Math.min(100, value));
  return (
    <div className={`activity-progress${compact ? " activity-progress-compact" : ""}`}>
      {!compact && <div className="activity-progress-heading">
        <span>{label}</span>
        {progress !== undefined && <strong>{progress}%</strong>}
      </div>}
      <div className={`activity-progress-track${progress === undefined ? " is-indeterminate" : ""}`}>
        <progress className="activity-progress-native" aria-label={label} max={100} value={progress} />
        <span className="activity-progress-fill" style={progress === undefined ? undefined : { width: `${progress}%` }} />
      </div>
    </div>
  );
}

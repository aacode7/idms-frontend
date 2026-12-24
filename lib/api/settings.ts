// Settings (FRS 3.3, 4.2), module audit_settings: notification email
// templates, allowed upload types with their size limits, and how long each
// workflow stage may take.

import { del, get, put } from "./client";

export type NotificationEvent =
  | "assigned"
  | "comment"
  | "mention"
  | "status_changed"
  | "due_soon"
  | "overdue"
  | "reminder";

export type EmailTemplate = {
  event: NotificationEvent;
  subject: string;
  body: string;
  updated_at: string | null;
};

export type FileTypeLimit = {
  extension: string;
  max_size_bytes: number;
  updated_at?: string;
};

export type LimitedStage = "editing" | "review" | "approval";
export type StageLimit = {
  stage: LimitedStage;
  allowed_days: number;
  warn_days_before: number;
  updated_at?: string;
};

export const listEmailTemplates = () =>
  get<{ placeholders: string[]; templates: EmailTemplate[] }>(
    "/settings/email-templates",
  );
export const saveEmailTemplate = (
  event: NotificationEvent,
  body: { subject: string; body: string },
) => put<EmailTemplate>(`/settings/email-templates/${event}`, body);

/** A file type that is not listed cannot be uploaded. */
export const listFileTypeLimits = () =>
  get<FileTypeLimit[]>("/settings/file-type-limits");
export const saveFileTypeLimit = (extension: string, maxSizeMb: number) =>
  put<FileTypeLimit>(`/settings/file-type-limits/${extension}`, {
    max_size_mb: maxSizeMb,
  });
export const removeFileType = (extension: string) =>
  del(`/settings/file-type-limits/${extension}`);

export const listStageLimits = () =>
  get<StageLimit[]>("/settings/stage-limits");
export const saveStageLimit = (
  stage: LimitedStage,
  body: { allowed_days: number; warn_days_before: number },
) => put<StageLimit>(`/settings/stage-limits/${stage}`, body);

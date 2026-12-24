// A project's team (FRS 3.5): each member holds one project role.

import { del, get, put } from "./client";
import type { UserRole } from "../../types/auth";

export type ProjectMember = {
  user_id: string;
  name: string;
  email: string;
  is_active: boolean;
  role_id: string;
  role_name: string;
  workflow_role: UserRole;
  added_at: string;
};

export const listMembers = (projectId: string) =>
  get<ProjectMember[]>(`/projects/${projectId}/members`);
/** Adds the person or changes their role; answers with the whole team. */
export const setMember = (projectId: string, userId: string, roleId: string) =>
  put<ProjectMember[]>(`/projects/${projectId}/members/${userId}`, {
    role_id: roleId,
  });
/** The last Project Manager can only be removed by an Admin. */
export const removeMember = (projectId: string, userId: string) =>
  del(`/projects/${projectId}/members/${userId}`);

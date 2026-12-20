"use client";

// Role names and definitions (FRS 3.3). Custom roles get their names from
// GET /roles, loaded once per page and shared by every screen. Built-in names
// are known without the request, so labels never wait for it.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { listRoles } from "./auth/api";
import { roleLabels, type RoleDefinition } from "../types/auth";

let roles: RoleDefinition[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function load(): Promise<void> {
  loading ??= listRoles()
    .then((values) => {
      roles = values;
      emit();
    })
    .catch(() => {
      // Older servers or no sign-in: built-in names only. Try again on the next load.
      loading = null;
    });
  return loading;
}

/** Load the roles again (after the Admin changes them). */
export function reloadRoles(): Promise<void> {
  loading = null;
  return load();
}

/** Replace one role in the shared list (after a save). */
export function storeRole(saved: RoleDefinition) {
  roles = roles?.some((role) => role.key === saved.key)
    ? roles.map((role) => (role.key === saved.key ? saved : role))
    : [...(roles ?? []), saved];
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function roleName(key: string | null | undefined, list: RoleDefinition[] | null = roles): string {
  if (!key) return "";
  return list?.find((role) => role.key === key)?.name ?? roleLabels[key] ?? "Custom role";
}

export function useRoles() {
  const list = useSyncExternalStore(subscribe, () => roles, () => null);
  useEffect(() => {
    void load();
  }, []);
  const label = useCallback((key: string | null | undefined) => roleName(key, list), [list]);
  return { roles: list, label };
}

export type RoleOption = { key: string; name: string; base_role: string };

const BUILT_IN_ORDER = ["admin", "project_manager", "editor", "reviewer", "approver"];

/** Roles that can be given now, in display order: active roles, Admin only as a
 * main role. ``keep`` stays in the list even if deactivated (the current value). */
export function roleOptions(
  list: RoleDefinition[] | null,
  { main, keep }: { main: boolean; keep?: string | null },
): RoleOption[] {
  const source: RoleOption[] = list
    ? list.filter((role) => role.key === keep || (role.is_active && (main || role.key !== "admin")))
    : BUILT_IN_ORDER.filter((key) => main || key !== "admin").map((key) => ({
        key,
        name: roleLabels[key],
        base_role: key,
      }));
  const options = source.map(({ key, name, base_role }) => ({ key, name, base_role }));
  if (keep && !options.some((option) => option.key === keep)) {
    options.push({ key: keep, name: roleName(keep, list), base_role: keep });
  }
  return options;
}

/** Sort position: built-in roles in workflow order, then custom roles as listed. */
export function roleOrder(key: string, list: RoleDefinition[] | null): number {
  const builtIn = BUILT_IN_ORDER.indexOf(key);
  if (builtIn >= 0) return builtIn;
  const index = list?.findIndex((role) => role.key === key) ?? -1;
  return index >= 0 ? index : 99;
}

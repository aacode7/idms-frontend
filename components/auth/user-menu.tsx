"use client";

import { useEffect, useRef, useState } from "react";
import { initials } from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import { useRoles } from "../../lib/roles";

/** The signed-in person's avatar and menu. Before the server has sign-in
 * it shows the same placeholder avatar as before. */
export function UserMenu({ avatarClassName }: { avatarClassName: string }) {
  const { mode, user, can, signOut } = useAuth();
  const { label: roleLabel } = useRoles();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") setOpen(false);
        return;
      }
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (mode !== "enabled" || !user) {
    return (
      <span className={avatarClassName} aria-label="IDMS workspace">
        ID
      </span>
    );
  }

  return (
    <div className="user-menu" ref={root}>
      <button
        type="button"
        className={`${avatarClassName} user-menu-trigger`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.name}`}
        onClick={() => setOpen((current) => !current)}
      >
        {initials(user.name, user.email)}
      </button>
      {open && (
        <div className="user-menu-panel" role="menu">
          <div className="user-menu-who">
            <strong>{user.name}</strong>
            <span>{user.email}</span>
            <em>{roleLabel(user.role)}</em>
          </div>
          {can("users.manage") && (
            <a role="menuitem" href="/admin/users">
              Manage users
            </a>
          )}
          <a role="menuitem" href="/account">
            Account and password
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

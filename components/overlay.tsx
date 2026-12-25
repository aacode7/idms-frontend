"use client";

import { useEffect, useState, type HTMLAttributes } from "react";
import { createPortal } from "react-dom";

/**
 * The dimmed backdrop of every dialog. It is drawn straight into <body>, so a
 * card that sets its own stacking (z-index, transform, animation) can never
 * push the dialog under the top bar or the sidebar.
 */
export function Overlay({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  if (!host) return null;
  return createPortal(
    <div className={className ? `delete-backdrop ${className}` : "delete-backdrop"} role="presentation" {...rest}>
      {children}
    </div>,
    host,
  );
}

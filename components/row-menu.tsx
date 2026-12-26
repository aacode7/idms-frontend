"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** The "More" button of a table row. The menu opens above everything else, so
 * a scrolling table never cuts it off; Escape or a click outside closes it. */
export function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  // The menu is placed once, so it closes when the page or table moves.
  useEffect(() => {
    if (!open) return;
    const close = () => menu.current?.hidePopover();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function place() {
    if (!button.current || !menu.current) return;
    const box = button.current.getBoundingClientRect();
    const height = menu.current.childElementCount * 38 + 14;
    const below = box.bottom + 6 + height <= window.innerHeight;
    menu.current.style.top = `${below ? box.bottom + 6 : box.top - 6 - height}px`;
    menu.current.style.right = `${document.documentElement.clientWidth - box.right}px`;
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="secondary row-menu-button"
        aria-label={label}
        aria-expanded={open}
        popoverTarget={id}
      >
        More <span aria-hidden="true">▾</span>
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="row-menu"
        role="group"
        aria-label={label}
        onBeforeToggle={(event) => event.newState === "open" && place()}
        onToggle={(event) => setOpen(event.newState === "open")}
        onClick={() => menu.current?.hidePopover()}
      >
        {children}
      </div>
    </>
  );
}

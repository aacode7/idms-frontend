"use client";

import { KeyboardEvent, useId, useMemo, useRef, useState } from "react";
import type { DirectoryUser } from "../../types/auth";

/** A project member who can be mentioned. */
export type Mentionable = DirectoryUser;

type Query = { start: number; text: string };

/** The "@text" being typed just before the caret, if any. */
function queryAt(value: string, caret: number): Query | null {
  const match = /(^|\s)@([^\s@]{0,40})$/.exec(value.slice(0, caret));
  return match ? { start: caret - match[2].length - 1, text: match[2].toLowerCase() } : null;
}

const matches = (person: Mentionable, text: string) =>
  !text ||
  person.name.toLowerCase().startsWith(text) ||
  person.name.toLowerCase().split(/\s+/).some((word) => word.startsWith(text)) ||
  person.email.toLowerCase().startsWith(text);

/** IDs of the picked people whose "@Name" is still in the text, for mention_ids. */
export function mentionedIds(value: string, picked: Mentionable[]): string[] {
  return [...new Set(picked.filter((person) => value.includes(`@${person.name}`)).map((person) => person.id))];
}

/**
 * A textarea where typing "@" offers the project's members (FRS 3.2). Picking one
 * inserts "@Name" and reports the person through onPick; the server emails the
 * people sent as mention_ids. Arrow keys move, Enter or Tab picks, Escape closes.
 */
export function MentionTextarea({
  value,
  onChange,
  people,
  onPick,
  rows = 3,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  people: Mentionable[];
  onPick: (person: Mentionable) => void;
  rows?: number;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [query, setQuery] = useState<Query | null>(null);
  const [active, setActive] = useState(0);

  const options = useMemo(
    () => (query ? people.filter((person) => matches(person, query.text)).slice(0, 6) : []),
    [people, query],
  );
  const open = options.length > 0;

  function edit(next: string, caret: number) {
    onChange(next);
    setQuery(queryAt(next, caret));
    setActive(0);
  }

  function pick(person: Mentionable) {
    if (!query) return;
    const caret = field.current?.selectionStart ?? value.length;
    const inserted = `@${person.name} `;
    onChange(value.slice(0, query.start) + inserted + value.slice(caret));
    onPick(person);
    setQuery(null);
    const position = query.start + inserted.length;
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(position, position);
    });
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : options.length - 1;
      setActive((current) => (current + step) % options.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      pick(options[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setQuery(null);
    }
  }

  return (
    <span className="wf-mention">
      <textarea
        ref={field}
        value={value}
        onChange={(event) => edit(event.target.value, event.target.selectionStart)}
        onKeyDown={keyDown}
        onBlur={() => setQuery(null)}
        maxLength={5000}
        rows={rows}
        placeholder={placeholder}
        autoFocus={autoFocus}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
      />
      {open && (
        <ul id={listId} className="wf-mention-list" role="listbox" aria-label="Mention a project member">
          {options.map((person, index) => (
            <li
              key={person.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? "wf-mention-on" : undefined}
              // Keep the textarea focused: pick on mouse down, before the blur closes the list.
              onMouseDown={(event) => {
                event.preventDefault();
                pick(person);
              }}
            >
              <strong>{person.name}</strong>
              <span>{person.email}</span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

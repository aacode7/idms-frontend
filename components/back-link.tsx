import type { ReactNode } from "react";

function BackArrow() {
  return (
    <span className="back-link-icon" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="14" height="14" focusable="false">
        <path
          d="M13 8H3.5M7.5 3.5 3 8l4.5 4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/**
 * The one back control of the app: a soft pill with an arrow. A link when it
 * has href; a button when it has onClick (e.g. the editor asks before leaving).
 * Styles: .back-link in app/styles.css.
 */
export function BackLink({
  href,
  onClick,
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never })) {
  const classes = className ? `back-link ${className}` : "back-link";
  const content = (
    <>
      <BackArrow />
      <span className="back-link-label">{children}</span>
    </>
  );
  if (href !== undefined) {
    return (
      <a className={classes} href={href}>
        {content}
      </a>
    );
  }
  return (
    <button className={classes} type="button" onClick={onClick}>
      {content}
    </button>
  );
}

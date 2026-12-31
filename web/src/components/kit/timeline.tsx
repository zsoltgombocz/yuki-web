import { useState, type ReactNode } from 'react';

/**
 * A run's steps as a feed in a card (the design's "What she did"): one row per step with its
 * icon, title, a muted line and its numbers on the right; a step with details folds open under
 * its row, behind the same small triangle as every fold.
 */
export function Timeline({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ol className="y-tl" aria-label={label}>
      {children}
    </ol>
  );
}

/** One step of a {@link Timeline}. */
export function TimelineItem({
  icon,
  tone,
  title,
  subtitle,
  aside,
  children,
  defaultOpen = false,
}: {
  icon: ReactNode;
  tone?: 'bad';
  title: ReactNode;
  subtitle?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const expandable = children !== undefined && children !== null && children !== false;
  const head = (
    <>
      <span className="y-tl-ic" data-tone={tone}>
        {icon}
      </span>
      <span className="y-tl-text">
        <span className="y-tl-t">{title}</span>
        {subtitle !== undefined && <span className="y-tl-s">{subtitle}</span>}
      </span>
      {aside !== undefined && <span className="y-tl-aside">{aside}</span>}
    </>
  );
  return (
    <li className="y-tl-i" data-tone={tone}>
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
          className="y-tl-row"
          data-fold="true"
        >
          {head}
        </button>
      ) : (
        <div className="y-tl-row">{head}</div>
      )}
      {expandable && open && <div className="y-tl-body">{children}</div>}
    </li>
  );
}

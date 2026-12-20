import { useState, type ReactNode } from 'react';
import { IconChevron } from '../icons';

/**
 * A vertical timeline: one compact row per step (icon, title, a muted line, numbers on the right)
 * that expands to its details. Used for a run's steps.
 */
export function Timeline({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ol className="y-timeline flex flex-col" aria-label={label}>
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
      <span className="y-step-icon" data-tone={tone}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[13px] font-medium">{title}</span>
        {subtitle !== undefined && (
          <span className="block truncate text-[12px] text-muted">{subtitle}</span>
        )}
      </span>
      {aside !== undefined && (
        <span className="flex shrink-0 items-center gap-3 text-[12px] text-muted tabular-nums">
          {aside}
        </span>
      )}
    </>
  );
  return (
    <li className="pb-2">
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
          className="flex w-full items-center gap-3 rounded-lg py-0.5 hover:bg-hover"
        >
          {head}
          <IconChevron
            className={`size-3.5 shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}
          />
        </button>
      ) : (
        <div className="flex w-full items-center gap-3 py-0.5 pr-[1.375rem]">{head}</div>
      )}
      {expandable && open && <div className="mt-2 ml-10">{children}</div>}
    </li>
  );
}

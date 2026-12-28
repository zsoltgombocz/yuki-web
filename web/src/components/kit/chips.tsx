import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { nodeHref } from '../../lib/node-links';
import { kindInfo, laneLabel, shortId } from '../../lib/runs';
import { TYPE_STYLE_CLASS } from './node-colors';
import { KindIcon } from './kind-icon';
import { IconBackup, IconBubble, IconClock, IconHash, IconShield } from '../icons';

/*
 * Entity chips: every person, run, lane, mind node, promise and job looks and links the same way
 * everywhere. Names and titles come from people and the model: they are rendered as text, and
 * links are built from encoded ids only.
 */

/** A stable 0–5 colour slot for a name, so a person keeps their avatar colour everywhere. */
export function avatarHue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 6;
}

/** The initial shown in an avatar. */
export function initial(name: string): string {
  // The first grapheme, so an emoji or an accented letter stays whole.
  const first = new Intl.Segmenter().segment(name.trim())[Symbol.iterator]().next();
  return first.done === true ? '?' : first.value.segment.toUpperCase();
}

/** A round avatar with the person's initial. */
export function Avatar({ name, size }: { name: string; size?: 'md' }) {
  return (
    <span className="y-avatar" data-hue={avatarHue(name)} data-size={size} aria-hidden="true">
      {initial(name)}
    </span>
  );
}

function ChipBody({
  to,
  title,
  mono,
  label,
  children,
}: {
  to?: string;
  title?: string;
  mono?: boolean;
  label?: string;
  children: ReactNode;
}) {
  if (to !== undefined)
    return (
      <Link
        to={to}
        className="y-chip"
        data-mono={mono === true ? 'true' : undefined}
        title={title}
        aria-label={label}
        onClick={(e) => {
          // A chip inside a clickable row opens its own target, not the row's.
          e.stopPropagation();
        }}
      >
        {children}
      </Link>
    );
  return (
    <span
      className="y-chip"
      data-mono={mono === true ? 'true' : undefined}
      title={title}
      aria-label={label}
    >
      {children}
    </span>
  );
}

/** Wraps a chip with a preview card that opens on hover or keyboard focus. */
function WithPreview({ preview, children }: { preview?: ReactNode; children: ReactNode }) {
  if (preview === undefined) return <>{children}</>;
  return (
    <span className="y-hover">
      {children}
      <span className="y-hover-card" role="tooltip">
        {preview}
      </span>
    </span>
  );
}

/** A person: avatar initial and name. Links to their runs unless `to` says otherwise. */
export function PersonChip({
  id,
  name,
  to,
  preview,
}: {
  id: string | null;
  name: string;
  to?: string | null;
  preview?: ReactNode;
}) {
  const href =
    to === null
      ? undefined
      : (to ?? (id !== null ? `/runs?person=${encodeURIComponent(id)}` : undefined));
  return (
    <WithPreview preview={preview}>
      <ChipBody
        {...(href !== undefined ? { to: href } : {})}
        {...(id !== null ? { title: id } : {})}
        label={`Person ${name}`}
      >
        <Avatar name={name} />
        <span>{name}</span>
      </ChipBody>
    </WithPreview>
  );
}

/** A run: its kind icon and short id. `to` is where it opens (the drawer or the full page). */
export function RunChip({
  runId,
  kind,
  to,
  preview,
}: {
  runId: string;
  kind?: string;
  to: string;
  preview?: ReactNode;
}) {
  return (
    <WithPreview preview={preview}>
      <ChipBody
        to={to}
        mono
        title={runId}
        label={`Run ${runId}${kind !== undefined ? `, ${kindInfo(kind).label}` : ''}`}
      >
        {kind !== undefined ? (
          <KindIcon icon={kindInfo(kind).icon} className="y-chip-icon" />
        ) : (
          <IconBubble className="y-chip-icon" />
        )}
        <span>{shortId(runId, 7)}</span>
      </ChipBody>
    </WithPreview>
  );
}

/** A lane: `# general` for a channel, a bubble and `DM with Morgan` for a DM. */
export function LaneChip({ lane, laneName }: { lane: string | null; laneName: string }) {
  const label = laneLabel(laneName);
  const dm = /^DM\b/i.test(label);
  const text = dm ? label : label.replace(/^#/, '');
  return (
    <ChipBody
      {...(lane !== null ? { to: `/runs?lane=${encodeURIComponent(lane)}`, title: lane } : {})}
      label={`Lane ${label}`}
    >
      {dm ? <IconBubble className="y-chip-icon" /> : <IconHash className="y-chip-icon" />}
      <span>{text}</span>
    </ChipBody>
  );
}

/** A mind node: its type's colour dot and title. Opens the node (its Mind page with its drawer). */
export function NodeChip({ title, type, id }: { title: string; type: string; id?: string }) {
  return (
    <ChipBody
      to={id !== undefined ? nodeHref(id, type) : '/mind/explore'}
      title={title}
      label={`Mind ${type}: ${title}`}
    >
      <span className={`y-dot ${TYPE_STYLE_CLASS[type] ?? 'bg-cat-note'}`} aria-hidden="true" />
      <span>{title}</span>
    </ChipBody>
  );
}

/** A promise: a shield and its text. Opens the Promises page. */
export function PromiseChip({ text }: { text: string }) {
  return (
    <ChipBody to="/promises" title={text} label={`Promise: ${text}`}>
      <IconShield className="y-chip-icon" />
      <span>{text}</span>
    </ChipBody>
  );
}

/** A background job or reminder: a clock and its name. Opens Jobs & reminders. */
export function JobChip({ name, backup }: { name: string; backup?: boolean }) {
  return (
    <ChipBody to={backup === true ? '/backup' : '/jobs'} title={name} label={`Job ${name}`}>
      {backup === true ? (
        <IconBackup className="y-chip-icon" />
      ) : (
        <IconClock className="y-chip-icon" />
      )}
      <span>{name}</span>
    </ChipBody>
  );
}

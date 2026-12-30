import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { activityBadge, categoryInfo, type ActivityIcon } from '../lib/activity-feed';
import type { ActivityEntry } from '../lib/schemas';
import { clockTime, exactTime, groupByDay } from '../lib/time';
import {
  IconAlert,
  IconBackup,
  IconBranch,
  IconBubble,
  IconDatabase,
  IconDollar,
  IconHeart,
  IconNight,
  IconWrench,
  type IconProps,
} from './icons';
import { LaneChip, RunChip } from './kit/chips';
import { rowActivation } from './kit/data-table';
import { StatusBadge } from './kit/status-badge';

const ICONS: Record<ActivityIcon, (p: IconProps) => ReactNode> = {
  reply: IconBubble,
  decision: IconBranch,
  heartbeat: IconHeart,
  memory: IconDatabase,
  tools: IconWrench,
  cost: IconDollar,
  alert: IconAlert,
  nightly: IconNight,
  backup: IconBackup,
};

/** A category's icon on its tinted square. */
export function CategoryIcon({ category }: { category: string }) {
  const info = categoryInfo(category);
  const I = ICONS[info.cat];
  return (
    <span className="y-cat-icon" data-cat={info.cat} title={info.label} aria-hidden="true">
      <I className="size-4" />
    </span>
  );
}

function isControl(target: EventTarget, item: Element): boolean {
  if (!(target instanceof Element)) return false;
  const c = target.closest('a, button');
  return c !== null && c !== item && item.contains(c);
}

/**
 * One activity entry in a feed: the time, the category's icon, her sentence, chips for the lane
 * and the run, and a badge for a refusal or failure. With a run and `onOpen`, the whole item opens it (click or
 * Enter). The entry's own `link` is never rendered (it points at whatever viewer the daemon is
 * configured with); the run link is built from the run id.
 */
export function ActivityItem({
  entry,
  laneNames,
  runHref,
  onOpen,
  selected,
}: {
  entry: ActivityEntry;
  now: number;
  laneNames: ReadonlyMap<string, string>;
  /** Where a run chip goes. */
  runHref: (runId: string) => string;
  onOpen?: (runId: string) => void;
  selected?: boolean;
}) {
  const badge = activityBadge(entry);
  const runId = entry.runId;
  const clickable = runId !== null && onOpen !== undefined;
  const laneName = entry.lane === null ? null : (laneNames.get(entry.lane) ?? entry.lane);
  const open = (how: 'open' | 'newtab' | null): void => {
    if (runId === null || how === null) return;
    if (how === 'newtab') window.open(runHref(runId), '_blank', 'noopener');
    else onOpen?.(runId);
  };
  const I = ICONS[categoryInfo(entry.category).cat];
  return (
    <li
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `${entry.text} (open the run)` : undefined}
      aria-current={selected === true ? 'true' : undefined}
      data-clickable={clickable ? 'true' : undefined}
      className="y-fi y-fi-icon outline-none"
      onClick={
        clickable
          ? (e: MouseEvent<HTMLLIElement>) => {
              open(
                rowActivation({
                  type: 'click',
                  metaKey: e.metaKey,
                  ctrlKey: e.ctrlKey,
                  fromControl: isControl(e.target, e.currentTarget),
                }),
              );
            }
          : undefined
      }
      onKeyDown={
        clickable
          ? (e: KeyboardEvent<HTMLLIElement>) => {
              const how = rowActivation({
                type: 'key',
                key: e.key,
                metaKey: e.metaKey,
                ctrlKey: e.ctrlKey,
                fromControl: isControl(e.target, e.currentTarget),
              });
              if (how !== null) {
                e.preventDefault();
                open(how);
              }
            }
          : undefined
      }
    >
      <time dateTime={entry.time} title={exactTime(entry.time)}>
        {clockTime(entry.time)}
      </time>
      <span className="y-fi-ic" title={categoryInfo(entry.category).label} aria-hidden="true">
        <I className="size-4" />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-start gap-2.5">
          <p className="line-clamp-2 min-w-0 flex-1 break-words" title={entry.text}>
            {entry.text}
          </p>
          {badge !== null && <StatusBadge tone={badge.tone} label={badge.label} />}
        </div>
        {(laneName !== null || runId !== null) && (
          <div className="flex flex-wrap gap-1.5">
            {laneName !== null && <LaneChip lane={entry.lane} laneName={laneName} />}
            {runId !== null && <RunChip runId={runId} to={runHref(runId)} />}
          </div>
        )}
      </div>
    </li>
  );
}

/** Activity entries, each day a section with its feed in a card (or one card without days). */
export function ActivityFeed({
  items,
  now,
  laneNames,
  runHref,
  onOpen,
  selectedRunId,
  byDay = true,
}: {
  items: readonly ActivityEntry[];
  now: number;
  laneNames: ReadonlyMap<string, string>;
  runHref: (runId: string) => string;
  onOpen?: (runId: string) => void;
  selectedRunId?: string | null;
  byDay?: boolean;
}) {
  const groups = byDay
    ? groupByDay(items, (e) => e.time, now)
    : [{ day: '', label: '', items: [...items] }];
  return (
    <div className="flex flex-col gap-7">
      {groups.map((g) => (
        <section key={g.day || 'all'} aria-label={g.label || 'Activity'} className="y-sec">
          {g.label !== '' && <h2 className="y-h2">{g.label}</h2>}
          <ol className="y-card y-feed">
            {g.items.map((e) => (
              <ActivityItem
                key={e.id}
                entry={e}
                now={now}
                laneNames={laneNames}
                runHref={runHref}
                {...(onOpen !== undefined ? { onOpen } : {})}
                selected={
                  selectedRunId !== null && selectedRunId !== undefined && e.runId === selectedRunId
                }
              />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** Lane ids to readable names, from the status's lanes. */
export function laneNameMap(lanes: readonly { lane: string; laneName: string }[] | undefined) {
  return new Map((lanes ?? []).map((l) => [l.lane, l.laneName]));
}

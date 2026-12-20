import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { activityBadge, categoryInfo, type ActivityIcon } from '../lib/activity-feed';
import type { ActivityEntry } from '../lib/schemas';
import { groupByDay } from '../lib/time';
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
import { RelTime } from './kit/rel-time';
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
 * One activity entry: category icon, her sentence, chips for the lane and the run, a badge for a
 * refusal or failure, and the time. With a run and `onOpen`, the whole item opens it (click or
 * Enter). The entry's own `link` is never rendered (it points at whatever viewer the daemon is
 * configured with); the run link is built from the run id.
 */
export function ActivityItem({
  entry,
  now,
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
  return (
    <li
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `${entry.text} (open the run)` : undefined}
      aria-current={selected === true ? 'true' : undefined}
      data-clickable={clickable ? 'true' : undefined}
      className={`relative flex gap-3 rounded-lg px-3 py-2.5 outline-none ${clickable ? 'cursor-pointer hover:bg-hover focus-visible:bg-brand-soft' : ''} ${selected === true ? 'bg-selected shadow-[inset_3px_0_0_var(--y-accent)]' : ''}`}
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
      <CategoryIcon category={entry.category} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <p className="line-clamp-2 min-w-0 flex-1 text-[13.5px] break-words" title={entry.text}>
            {entry.text}
          </p>
          {badge !== null && <StatusBadge tone={badge.tone} label={badge.label} />}
          <RelTime iso={entry.time} now={now} className="shrink-0 pt-0.5 text-[12px] text-muted" />
        </div>
        {(laneName !== null || runId !== null) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {laneName !== null && <LaneChip lane={entry.lane} laneName={laneName} />}
            {runId !== null && <RunChip runId={runId} to={runHref(runId)} />}
          </div>
        )}
      </div>
    </li>
  );
}

/** Activity entries, optionally under day separators. */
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
    <div className="flex flex-col gap-2">
      {groups.map((g) => (
        <section key={g.day || 'all'} aria-label={g.label || 'Activity'}>
          {g.label !== '' && <h3 className="y-day-label px-3 pt-2 pb-1">{g.label}</h3>}
          <ol className="flex flex-col">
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

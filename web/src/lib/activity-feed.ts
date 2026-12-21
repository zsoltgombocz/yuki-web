import type { ActivityEntry } from './schemas';
import type { StatusTone } from './runs';

/*
 * The activity log as a feed: each entry gets an icon and a colour by category, a badge when it
 * reports a refusal or a failure, and a readable category name for the filter chips.
 */

/** The icon of a category (mapped to a component by the feed). */
export type ActivityIcon =
  'reply' | 'decision' | 'heartbeat' | 'memory' | 'tools' | 'cost' | 'alert' | 'nightly' | 'backup';

interface CategoryInfo {
  /** The colour slot (`data-cat` of `.y-cat-icon`). */
  cat: ActivityIcon;
  label: string;
}

const CATEGORIES: Record<string, CategoryInfo> = {
  result: { cat: 'reply', label: 'Replies' },
  decision: { cat: 'decision', label: 'Decisions' },
  heartbeat: { cat: 'heartbeat', label: 'Heartbeats' },
  memory: { cat: 'memory', label: 'Memory' },
  tools: { cat: 'tools', label: 'Tools' },
  user_tools: { cat: 'tools', label: 'Her tools' },
  nightly: { cat: 'nightly', label: 'Nightly' },
  backup: { cat: 'backup', label: 'Backup' },
  alert: { cat: 'alert', label: 'Alerts' },
  cost: { cat: 'cost', label: 'Cost' },
};

/** The icon, colour and name of an activity category; unknown categories get a neutral look. */
export function categoryInfo(category: string): CategoryInfo {
  return CATEGORIES[category] ?? { cat: 'memory', label: category.replace(/_/g, ' ') };
}

const TYPE_LABEL: Record<string, string> = {
  // The runner drops a job that waited past its deadline (`reason: 'expired'`).
  job_dropped: 'job dropped',
  // Current cores no longer interrupt jobs for conversations; entries an earlier core wrote stay
  // readable.
  job_preempted: 'job interrupted',
  // The output content filter caught a text (front, layer, rule and action; never the words).
  content_filter: 'content filter',
};

/**
 * An activity entry's type for a badge: the runner's and the content filter's entries in words
 * (`job_dropped` → `job dropped`, `content_filter` → `content filter`), every other type as the
 * core writes it.
 */
export function activityTypeLabel(type: string): string {
  return TYPE_LABEL[type] ?? type;
}

/** A badge for an entry that reports a refusal or a failure, else null. */
export function activityBadge(
  e: Pick<ActivityEntry, 'category' | 'type' | 'text'>,
): { tone: StatusTone; label: string } | null {
  const type = e.type.toLowerCase();
  if (type.includes('fail') || type.includes('error')) return { tone: 'bad', label: 'failed' };
  // A decision the rules refused ("Chose not to check in … refused by quiet hours").
  if (type.includes('refus') || (e.category === 'decision' && /\brefused\b/i.test(e.text)))
    return { tone: 'quiet', label: 'refused' };
  if (e.category === 'alert') return { tone: 'bad', label: 'alert' };
  return null;
}

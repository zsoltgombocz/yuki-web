import { attentionItems, type AttentionInput, type AttentionItem } from './attention';
import type { ContentSummary } from './content';
import { firstLine } from './runs';

/*
 * The "Needs you" drawer: everything that waits for the owner, gathered from what the console
 * already reads. The attention items (daemon offline, budget, backup, heartbeats, stale promises,
 * updates) come first by seriousness, joined by the content items waiting for a review and the
 * memory merges proposed to her. A core without one of these lists simply adds nothing for it.
 */

/** What the drawer is computed from: the attention input plus the content board's list. */
export interface NeedsYouInput extends AttentionInput {
  /** The content list (absent on a core without the content routes). */
  content?:
    | {
        items: readonly Pick<ContentSummary, 'id' | 'title' | 'status'>[];
        counts: Readonly<Record<string, number>>;
      }
    | undefined;
}

const TONE_ORDER: Record<AttentionItem['tone'], number> = { bad: 0, warn: 1, info: 2 };

/** How many content items wait for the owner's review (from the list's counts, every item). */
export function contentInReview(content: NeedsYouInput['content']): number {
  if (content === undefined) return 0;
  return content.counts.review ?? content.items.filter((i) => i.status === 'review').length;
}

/** How many merge proposals are open. */
export function openMergeCount(merges: AttentionInput['merges']): number {
  return merges?.filter((m) => m.status === 'open').length ?? 0;
}

/** Every item of the drawer, most serious first (the order within a tone is kept). */
export function needsYouItems(input: NeedsYouInput): AttentionItem[] {
  const out = attentionItems(input);
  const review = contentInReview(input.content);
  if (review > 0) {
    const first = input.content?.items.find((i) => i.status === 'review');
    out.push({
      key: 'content',
      tone: 'warn',
      title:
        review === 1
          ? '1 content item waits for your review'
          : `${String(review)} content items wait for your review`,
      detail:
        first !== undefined
          ? (firstLine(first.title, 90) ?? '')
          : 'Approve, ask for changes or reject.',
      to: first !== undefined ? `/content?content=${encodeURIComponent(first.id)}` : '/content',
      action: 'Review',
    });
  }
  const merges = openMergeCount(input.merges);
  if (merges > 0)
    out.push({
      key: 'merges',
      tone: 'info',
      title: merges === 1 ? '1 memory merge proposed' : `${String(merges)} memory merges proposed`,
      detail: 'Memories she thinks say the same thing: apply or reject each.',
      to: '/memory?tab=merges',
      action: 'Decide',
    });
  return out
    .map((item, i) => ({ item, i }))
    .sort((a, b) => TONE_ORDER[a.item.tone] - TONE_ORDER[b.item.tone] || a.i - b.i)
    .map((x) => x.item);
}

/** The top-bar badge: how many things wait and the worst tone, or null when nothing does. */
export function needsYouBadge(
  items: readonly AttentionItem[],
): { count: number; tone: AttentionItem['tone'] } | null {
  if (items.length === 0) return null;
  const tone = items.some((i) => i.tone === 'bad')
    ? 'bad'
    : items.some((i) => i.tone === 'warn')
      ? 'warn'
      : 'info';
  return { count: items.length, tone };
}

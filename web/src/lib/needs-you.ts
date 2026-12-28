import { attentionItems, type AttentionInput, type AttentionItem } from './attention';
import type { ContentSummary } from './content';
import type { ServerAttention, ServerAttentionItem } from './mind2';
import { nodeHref } from './node-links';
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
  items: readonly NeedsYouItem[],
): { count: number; tone: NeedsYouItem['tone'] } | null {
  if (items.length === 0) return null;
  const tone = items.some((i) => i.tone === 'bad')
    ? 'bad'
    : items.some((i) => i.tone === 'warn')
      ? 'warn'
      : 'info';
  return { count: items.length, tone };
}

/**
 * One entry of the drawer: a client attention item, or one the server computed (contract
 * 2.35.0). An ask of hers to the owner carries its node id, so it can be answered inline.
 */
export interface NeedsYouItem {
  key: string;
  tone: AttentionItem['tone'];
  title: string;
  detail: string;
  to: string;
  action: string;
  /** Her ask to the owner, answerable in place (`ask_answer`) or dropped as not needed. */
  askId?: string;
  /** A node the owner can end in place ("Not needed": a stale promise). */
  endNodeId?: string;
}

const SEVERITY_TONE: Record<string, AttentionItem['tone']> = {
  alert: 'bad',
  warn: 'warn',
  info: 'info',
};

/** The mind node a server attention item points at (`mind_node`, or `node` on an older core). */
function nodeRefId(i: Pick<ServerAttentionItem, 'ref'>): string | undefined {
  return i.ref !== null && (i.ref.type === 'mind_node' || i.ref.type === 'node')
    ? i.ref.id
    : undefined;
}

/**
 * Where a server attention item is decided, and the link's label. An item about a node opens that
 * node (its page with its drawer open), not just the page that lists it.
 */
export function attentionTarget(i: Pick<ServerAttentionItem, 'kind' | 'ref'>): {
  to: string;
  action: string;
} {
  const id = i.ref?.id;
  const node = nodeRefId(i);
  switch (i.kind) {
    case 'owner_ask':
      return { to: id !== undefined ? nodeHref(id, 'ask') : '/mind/curiosities', action: 'Open' };
    case 'capability_request':
      return {
        to: node !== undefined ? nodeHref(node, 'capability') : '/mind/capabilities',
        action: 'Decide',
      };
    case 'capability_gap':
      return {
        to: node !== undefined ? nodeHref(node, 'gap') : '/mind/capabilities',
        action: 'Decide',
      };
    case 'content_review':
      return {
        to: id !== undefined ? `/content?content=${encodeURIComponent(id)}` : '/content',
        action: 'Review',
      };
    case 'stale_commitment':
      return i.ref?.type === 'promise'
        ? { to: '/promises', action: 'Decide' }
        : {
            to: node !== undefined ? nodeHref(node, 'commitment') : '/mind/commitments',
            action: 'Open',
          };
    case 'merge':
      return { to: '/memory?tab=merges', action: 'Decide' };
    case 'budget':
      return { to: '/costs', action: 'Open Costs' };
    case 'backup':
      return { to: '/backup', action: 'Open Backup' };
    case 'update':
      return { to: '/update', action: 'Review' };
    case 'persona_request':
      return { to: '/persona', action: 'Review' };
    case 'analysis_warning':
      return { to: '/health', action: 'Open Health' };
    default:
      return node !== undefined
        ? { to: nodeHref(node), action: 'Open' }
        : { to: '/health', action: 'Open' };
  }
}

/**
 * The drawer's entries from the server's list, most serious first (the server's order kept within
 * a tone); `offline` from the client goes first when the daemon does not answer.
 */
export function serverNeedsYouItems(
  attention: ServerAttention,
  offline: NeedsYouItem | null = null,
): NeedsYouItem[] {
  const items: NeedsYouItem[] = attention.items.map((i) => {
    const target = attentionTarget(i);
    const node = nodeRefId(i);
    return {
      key: i.id,
      tone: SEVERITY_TONE[i.severity] ?? 'info',
      title: i.title,
      detail: i.detail ?? '',
      ...target,
      ...(i.kind === 'owner_ask' && i.ref !== null ? { askId: i.ref.id } : {}),
      ...(i.kind === 'stale_commitment' && node !== undefined ? { endNodeId: node } : {}),
    };
  });
  const sorted = items
    .map((item, n) => ({ item, n }))
    .sort((a, b) => TONE_ORDER[a.item.tone] - TONE_ORDER[b.item.tone] || a.n - b.n)
    .map((x) => x.item);
  return offline !== null ? [offline, ...sorted] : sorted;
}

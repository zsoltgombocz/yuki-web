/*
 * Links to one node of her mind. A node opens where it is decided: a commitment on Commitments,
 * a question or a result on Curiosities & results, a capability on Capabilities, each with the
 * node's own drawer open (`?node=<id>`); a node with no list of its own (an opinion, a habit, …)
 * opens in the graph on Explore, whose details panel reads the same parameter.
 */

/** The URL parameter that opens a node's drawer on a Mind page. */
export const NODE_PARAM = 'node';

/** The Mind page that lists a node type, or Explore for a type without a list of its own. */
export function nodePagePath(type: string | null | undefined): string {
  switch (type) {
    case 'commitment':
    case 'deliverable':
    case 'situation':
      return '/mind/commitments';
    case 'curiosity':
    case 'result':
    case 'ask':
      return '/mind/curiosities';
    case 'capability':
    case 'gap':
      return '/mind/capabilities';
    default:
      return '/mind/explore';
  }
}

/** The link that opens one node: its page with its drawer (or the graph with it selected). */
export function nodeHref(id: string, type?: string | null): string {
  return `${nodePagePath(type)}?${NODE_PARAM}=${encodeURIComponent(id)}`;
}

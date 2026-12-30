import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AskActions } from '../components/ask-actions';
import { MindHeader, MonitorError, NodeCard, personName } from '../components/monitor-kit';
import { EmptyCard, Itch, SkeletonRows } from '../components/kit/states';
import { WithNodeDrawer } from '../components/node-drawer';
import { ClosedNodes, NodeFilterBar, NodeGroupList } from '../components/node-list-kit';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import {
  audienceOf,
  curiosityGroups,
  type CuriosityGroup,
  mind2Keys,
  mindNodeListSchema,
  type MindNodeItem,
} from '../lib/mind2';
import { askIsOpen } from '../lib/monitor-actions';
import { NODE_PARAM } from '../lib/node-links';
import { isClosedNode, nodeMatches, NO_NODE_FILTER, type NodeFilter } from '../lib/node-list';
import { usePersonaName } from '../lib/persona-name';
import { useNow, usePeople } from '../lib/shell-data';

/*
 * Mind › Curiosities & results: what waits for the owner (her questions to him, curiosities only
 * he can answer), what she wonders about (grounded in something, or not), what she parked, and
 * the results of her research with who they are for ("no audience": nothing follows from it).
 * A search and a status filter narrow the lists; each group shows what changed this week and folds
 * the rest; closed items are folded at the end. A question is answered or dropped in place; park,
 * reopen, drop and close are `mind_transition` requests.
 */

const QUERY = { type: 'curiosity,result,ask', limit: 500 };

/** How a curiosity stands (grounded in something or not) and who a result is for. */
function Flags({ n, people }: { n: MindNodeItem; people: ReadonlyMap<string, string> }) {
  if (n.type === 'ask') return null;
  if (n.type === 'curiosity')
    return (
      <p className="y-d">
        {n.groundId !== null ? (
          'grounded in something she read or heard'
        ) : (
          <span className="text-warn-fg">not grounded yet</span>
        )}
      </p>
    );
  const audience = audienceOf(n);
  return (
    <p className="y-d">
      {audience.length > 0
        ? `for ${audience.map((id) => personName(people, id)).join(', ')}`
        : 'no audience: just for her'}
    </p>
  );
}

/** The labels of the page's sections, after the design. */
const SECTION_LABELS: Record<CuriosityGroup, string> = {
  needs_owner: 'Needs you',
  open: 'Open questions',
  results: 'What research found',
  parked: 'Parked',
};

/** The order of the sections: what needs the owner, her open questions, results, parked. */
const SECTION_ORDER: readonly CuriosityGroup[] = ['needs_owner', 'open', 'results', 'parked'];

export function MindCuriositiesPage() {
  const name = usePersonaName();
  const now = useNow(30_000);
  const people = usePeople();
  const [params] = useSearchParams();
  const selectedId = params.get(NODE_PARAM);
  const [filter, setFilter] = useState<NodeFilter>(NO_NODE_FILTER);
  const q = useQuery({
    queryKey: mind2Keys.nodes(QUERY),
    queryFn: ({ signal }) => getJson('/api/v1/mind/nodes', mindNodeListSchema, QUERY, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const view = useMemo(() => {
    if (q.data === undefined) return null;
    // The node open in the drawer stays in its list whatever the filter says.
    const matching = q.data.items.filter(
      (n) => n.id === selectedId || nodeMatches(n, filter, people),
    );
    return {
      matching,
      groups: curiosityGroups(matching),
      closed: matching.filter(isClosedNode),
    };
  }, [q.data, filter, people, selectedId]);

  const maxActivation = Math.max(0, ...(view?.groups.open ?? []).map((n) => n.activation ?? 0));
  const card = (n: MindNodeItem) => (
    <NodeCard
      key={n.id}
      node={n}
      now={now}
      people={people}
      badge={
        n.type === 'curiosity' && n.activation !== null && n.activation > 0 ? (
          <Itch level={Math.ceil(n.activation * 5)} />
        ) : undefined
      }
      extra={<Flags n={n} people={people} />}
      {...(n.type === 'ask'
        ? { actions: askIsOpen(n.status) ? <AskActions askId={n.id} /> : null }
        : {})}
    />
  );

  return (
    <WithNodeDrawer>
      <MindHeader
        title="Curiosities & results"
        sub={`What ${name} wonders about, what she asks you, and what her research found.`}
      />
      {q.isPending ? (
        <>
          <h2 className="y-h2">Open questions</h2>
          <SkeletonRows rows={4} label="Loading her questions" />
        </>
      ) : q.isError ? (
        <MonitorError error={q.error} what="Her questions" onRetry={() => void q.refetch()} />
      ) : view !== null && q.data.items.length === 0 ? (
        <EmptyCard title="No questions yet">
          After a few conversations she picks her own questions. They show up here, with what her
          research found.
        </EmptyCard>
      ) : view !== null ? (
        <>
          <NodeFilterBar
            nodes={q.data.items}
            filter={filter}
            onChange={setFilter}
            shown={view.matching.length}
          />
          {SECTION_ORDER.filter((k) => k !== 'parked' || view.groups.parked.length > 0).map((k) => (
            <section key={k} aria-label={SECTION_LABELS[k]} className="y-sec">
              <h2 className="y-h2">
                {SECTION_LABELS[k]} <span className="y-h2-n">{view.groups[k].length}</span>
              </h2>
              {k === 'needs_owner' && view.groups[k].length === 0 ? (
                <EmptyCard title="Nothing waits for you">
                  When she asks you something, it shows up here.
                </EmptyCard>
              ) : (
                <NodeGroupList
                  items={view.groups[k]}
                  now={now}
                  selectedId={selectedId}
                  pinned={() => k === 'needs_owner'}
                  render={card}
                />
              )}
              {k === 'open' && maxActivation > 0 && (
                <p className="y-d">More bars: it is more on her mind right now.</p>
              )}
            </section>
          ))}
          <ClosedNodes title="Closed" items={view.closed} selectedId={selectedId} render={card} />
        </>
      ) : null}
    </WithNodeDrawer>
  );
}

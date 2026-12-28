import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AskActions } from '../components/ask-actions';
import { MindHeader, MonitorError, NodeCard, personName } from '../components/monitor-kit';
import { WithNodeDrawer } from '../components/node-drawer';
import { ClosedNodes, NodeFilterBar, NodeGroupList } from '../components/node-list-kit';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import {
  audienceOf,
  curiosityGroups,
  CURIOSITY_GROUPS,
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

function Flags({ n, people }: { n: MindNodeItem; people: ReadonlyMap<string, string> }) {
  if (n.type === 'ask') return null;
  if (n.type === 'curiosity')
    return (
      <p className="mt-1 text-[12px]">
        {n.groundId !== null ? (
          <span className="y-chip">grounded</span>
        ) : (
          <span className="y-chip text-warn-fg">not grounded</span>
        )}
      </p>
    );
  const audience = audienceOf(n);
  return (
    <p className="mt-1 text-[12px]">
      {audience.length > 0 ? (
        <span className="y-chip">
          for {audience.map((id) => personName(people, id)).join(', ')}
        </span>
      ) : (
        <span className="y-chip text-muted">no audience</span>
      )}
    </p>
  );
}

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

  const card = (n: MindNodeItem) => (
    <NodeCard
      key={n.id}
      node={n}
      now={now}
      people={people}
      extra={<Flags n={n} people={people} />}
      {...(n.type === 'ask'
        ? { actions: askIsOpen(n.status) ? <AskActions askId={n.id} /> : null }
        : {})}
    />
  );

  return (
    <WithNodeDrawer>
      <MindHeader title="Curiosities & results" sub={`What ${name} wonders about and found`} />
      {q.isPending ? (
        <div className="y-skeleton h-48 w-full" />
      ) : q.isError ? (
        <MonitorError error={q.error} what="Curiosities" onRetry={() => void q.refetch()} />
      ) : view !== null ? (
        <>
          <NodeFilterBar
            nodes={q.data.items}
            filter={filter}
            onChange={setFilter}
            shown={view.matching.length}
          />
          <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]">
            {CURIOSITY_GROUPS.map((g) => (
              <section key={g.key} aria-label={g.label} className="flex min-w-0 flex-col gap-2">
                <h2 className="text-[13px] font-semibold">
                  {g.label}{' '}
                  <span className="font-normal text-muted tabular-nums">
                    {view.groups[g.key].length}
                  </span>
                </h2>
                <NodeGroupList
                  items={view.groups[g.key]}
                  now={now}
                  selectedId={selectedId}
                  pinned={() => g.key === 'needs_owner'}
                  render={card}
                />
              </section>
            ))}
          </div>
          <ClosedNodes
            title="Closed, answered, dropped"
            items={view.closed}
            selectedId={selectedId}
            render={card}
          />
        </>
      ) : null}
    </WithNodeDrawer>
  );
}

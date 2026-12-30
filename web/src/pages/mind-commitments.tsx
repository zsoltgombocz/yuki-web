import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { MindHeader, MonitorError, NodeCard } from '../components/monitor-kit';
import { EmptyCard, SkeletonRows } from '../components/kit/states';
import { WithNodeDrawer } from '../components/node-drawer';
import { ClosedNodes, NodeFilterBar, NodeGroupList } from '../components/node-list-kit';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import {
  commitmentBoard,
  mind2Keys,
  mindNodeListSchema,
  situationGroups,
  SITUATION_GROUPS,
  situationTime,
  staleReason,
  type MindNodeItem,
} from '../lib/mind2';
import { NODE_PARAM } from '../lib/node-links';
import { nodeMatches, NO_NODE_FILTER, type NodeFilter } from '../lib/node-list';
import { usePersonaName } from '../lib/persona-name';
import { useNow, usePeople } from '../lib/shell-data';

/*
 * Mind › Commitments: what she promised and the work she finished as one list in the order the
 * owner decides (needs your decision, she is working on it, waiting on someone, finished but not
 * delivered, delivered this week), with due times in plain words and stale ones flagged; then
 * what goes on with the people she knows (upcoming, going on, ended: ask how it went). A search
 * and a status filter narrow both; each section shows what changed this week (and anything
 * stale) and folds the rest; what is closed or delivered long ago is folded at the end. Every
 * move is a `mind_transition` request.
 */

const COMMITMENTS_QUERY = { type: 'commitment,deliverable', limit: 500 };
const SITUATIONS_QUERY = { type: 'situation', limit: 200 };

export function MindCommitmentsPage() {
  const name = usePersonaName();
  const now = useNow(30_000);
  const people = usePeople();
  const commitments = useQuery({
    queryKey: mind2Keys.nodes(COMMITMENTS_QUERY),
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/nodes', mindNodeListSchema, COMMITMENTS_QUERY, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const situations = useQuery({
    queryKey: mind2Keys.nodes(SITUATIONS_QUERY),
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/nodes', mindNodeListSchema, SITUATIONS_QUERY, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const [params] = useSearchParams();
  const selectedId = params.get(NODE_PARAM);
  const [filter, setFilter] = useState<NodeFilter>(NO_NODE_FILTER);
  const all = useMemo(
    () => [...(commitments.data?.items ?? []), ...(situations.data?.items ?? [])],
    [commitments.data, situations.data],
  );
  const view = useMemo(() => {
    // The node open in the drawer stays listed whatever the filter says.
    const keep = (n: MindNodeItem): boolean =>
      n.id === selectedId || nodeMatches(n, filter, people);
    const c = commitments.data?.items.filter(keep);
    const s = situations.data?.items.filter(keep);
    const board = c === undefined ? null : commitmentBoard(c, now);
    const groups = s === undefined ? null : situationGroups(s);
    const listed = new Set(
      [...Object.values(board ?? {}), ...Object.values(groups ?? {})].flat().map((n) => n.id),
    );
    const closed = [...(c ?? []), ...(s ?? [])]
      .filter((n) => !listed.has(n.id))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return { board, groups, closed, shown: (c?.length ?? 0) + (s?.length ?? 0) };
  }, [commitments.data, situations.data, filter, people, selectedId, now]);
  const { board, groups } = view;
  const isStale = (n: MindNodeItem): boolean => staleReason(n, now) !== null;
  // One list in the order the owner decides: what needs him, what she works on, what waits,
  // what is finished but not told, what was delivered this week.
  const sections =
    board === null
      ? []
      : [
          {
            key: 'decide',
            label: 'Needs your decision',
            items: [
              ...board.open,
              ...board.in_progress,
              ...board.waiting,
              ...board.fulfilled,
            ].filter(isStale),
            empty: {
              title: 'Nothing to decide',
              text: 'When a promise gets stuck, it comes here.',
            },
          },
          {
            key: 'working',
            label: 'She is working on it',
            items: [...board.open, ...board.in_progress].filter((n) => !isStale(n)),
            empty: {
              title: 'No open promises',
              text: 'Promises she makes in conversations are listed here.',
            },
          },
          {
            key: 'waiting',
            label: 'Waiting on someone',
            items: board.waiting.filter((n) => !isStale(n)),
          },
          {
            key: 'fulfilled',
            label: 'Finished, not delivered yet',
            items: board.fulfilled.filter((n) => !isStale(n)),
          },
          { key: 'delivered', label: 'Delivered this week', items: board.delivered },
        ];
  const commitmentCard = (n: MindNodeItem) => (
    <NodeCard key={n.id} node={n} now={now} people={people} stale={staleReason(n, now)} />
  );
  const situationCard = (n: MindNodeItem) => (
    <NodeCard
      key={n.id}
      node={{ ...n, dueAt: null }}
      now={now}
      people={people}
      extra={<p className="y-d">{situationTime(n, now)}</p>}
    />
  );
  const situationCount =
    groups === null ? 0 : SITUATION_GROUPS.reduce((sum, g) => sum + groups[g.key].length, 0);

  return (
    <WithNodeDrawer>
      <MindHeader title="Commitments" sub={`What ${name} promised and what goes on with people.`} />
      {all.length > 0 && (
        <NodeFilterBar nodes={all} filter={filter} onChange={setFilter} shown={view.shown} />
      )}
      {commitments.isPending ? (
        <>
          <h2 className="y-h2">Needs your decision</h2>
          <SkeletonRows rows={3} label="Loading the commitments" />
        </>
      ) : commitments.isError ? (
        <MonitorError
          error={commitments.error}
          what="The commitments"
          onRetry={() => void commitments.refetch()}
        />
      ) : (
        sections
          .filter((sec) => sec.items.length > 0 || sec.empty !== undefined)
          .map((sec) => (
            <section key={sec.key} className="y-sec" aria-label={sec.label}>
              <h2 className="y-h2">
                {sec.label} <span className="y-h2-n">{sec.items.length}</span>
              </h2>
              {sec.items.length === 0 && sec.empty !== undefined ? (
                <EmptyCard title={sec.empty.title}>{sec.empty.text}</EmptyCard>
              ) : (
                <NodeGroupList
                  items={sec.items}
                  now={now}
                  selectedId={selectedId}
                  pinned={sec.key === 'decide' ? () => true : isStale}
                  render={commitmentCard}
                />
              )}
            </section>
          ))
      )}

      <section className="y-sec" aria-label="What is going on with people">
        <h2 className="y-h2">
          What is going on with people <span className="y-h2-n">{situationCount}</span>
        </h2>
        {situations.isPending ? (
          <SkeletonRows rows={2} lines={1} tight label="Loading the situations" />
        ) : situations.isError ? (
          <MonitorError
            error={situations.error}
            what="Situations"
            onRetry={() => void situations.refetch()}
          />
        ) : groups !== null && situationCount === 0 ? (
          <EmptyCard title="Nothing going on">
            What she hears about people&apos;s lives (an exam, a move) shows up here.
          </EmptyCard>
        ) : groups !== null ? (
          SITUATION_GROUPS.filter((g) => groups[g.key].length > 0).map((g) => (
            <div key={g.key} className="flex flex-col gap-2" aria-label={g.label}>
              <h3 className="y-h3">
                {g.label} <span className="tabular-nums">{groups[g.key].length}</span>
              </h3>
              <NodeGroupList
                items={groups[g.key]}
                now={now}
                selectedId={selectedId}
                pinned={(n) => n.status !== 'ended'}
                render={situationCard}
              />
            </div>
          ))
        ) : null}
      </section>
      <ClosedNodes
        title="Closed"
        items={view.closed}
        selectedId={selectedId}
        render={(n) => (n.type === 'situation' ? situationCard(n) : commitmentCard(n))}
      />
    </WithNodeDrawer>
  );
}

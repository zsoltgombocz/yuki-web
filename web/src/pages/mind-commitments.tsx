import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { MindHeader, MonitorError, NodeCard } from '../components/monitor-kit';
import { WithNodeDrawer } from '../components/node-drawer';
import { ClosedNodes, NodeFilterBar, NodeGroupList } from '../components/node-list-kit';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import {
  commitmentBoard,
  COMMITMENT_COLUMNS,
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
 * Mind › Commitments: what she promised and the work she finished, on a board (open, in
 * progress, waiting, finished but not delivered, delivered in the last week), with due times in
 * plain words and stale ones flagged; and the situations of the people she knows (upcoming,
 * going on, ended: ask how it went). A search and a status filter narrow both; each column shows
 * what changed this week (and anything stale) and folds the rest; what is closed or delivered
 * long ago is folded at the end. Every move is a `mind_transition` request.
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
  const staleCount =
    board === null
      ? 0
      : Object.values(board)
          .flat()
          .filter((n) => staleReason(n, now) !== null).length;
  const commitmentCard = (n: MindNodeItem) => (
    <NodeCard key={n.id} node={n} now={now} people={people} stale={staleReason(n, now)} />
  );
  const situationCard = (n: MindNodeItem) => (
    <NodeCard
      key={n.id}
      node={{ ...n, dueAt: null }}
      now={now}
      people={people}
      extra={<p className="mt-1 text-[12px] text-muted">{situationTime(n, now)}</p>}
    />
  );

  return (
    <WithNodeDrawer>
      <MindHeader title="Commitments" sub={`What ${name} promised and what goes on with people`} />
      {all.length > 0 && (
        <NodeFilterBar nodes={all} filter={filter} onChange={setFilter} shown={view.shown} />
      )}
      {commitments.isPending ? (
        <div className="y-skeleton h-48 w-full" />
      ) : commitments.isError ? (
        <MonitorError
          error={commitments.error}
          what="The commitments board"
          onRetry={() => void commitments.refetch()}
        />
      ) : board !== null ? (
        <>
          {staleCount > 0 && (
            <p className="text-[12.5px] font-semibold text-warn-fg" role="note">
              {staleCount === 1 ? '1 commitment needs' : `${String(staleCount)} commitments need`} a
              look.
            </p>
          )}
          <div
            className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]"
            aria-label="Commitments board"
          >
            {COMMITMENT_COLUMNS.map((c) => (
              <section key={c.key} aria-label={c.label} className="flex min-w-0 flex-col gap-2">
                <h2 className="text-[13px] font-semibold">
                  {c.label}{' '}
                  <span className="font-normal text-muted tabular-nums">{board[c.key].length}</span>
                </h2>
                <NodeGroupList
                  items={board[c.key]}
                  now={now}
                  selectedId={selectedId}
                  pinned={(n) => staleReason(n, now) !== null}
                  render={commitmentCard}
                />
              </section>
            ))}
          </div>
        </>
      ) : null}

      <h2 className="mt-2 text-[15px] font-semibold">Situations</h2>
      {situations.isPending ? (
        <div className="y-skeleton h-24 w-full" />
      ) : situations.isError ? (
        <MonitorError
          error={situations.error}
          what="Situations"
          onRetry={() => void situations.refetch()}
        />
      ) : groups !== null ? (
        <div
          className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]"
          aria-label="Situations"
        >
          {SITUATION_GROUPS.map((g) => (
            <section key={g.key} aria-label={g.label} className="flex min-w-0 flex-col gap-2">
              <h3 className="text-[13px] font-semibold">
                {g.label}{' '}
                <span className="font-normal text-muted tabular-nums">{groups[g.key].length}</span>
              </h3>
              <NodeGroupList
                items={groups[g.key]}
                now={now}
                selectedId={selectedId}
                pinned={(n) => n.status !== 'ended'}
                render={situationCard}
              />
            </section>
          ))}
        </div>
      ) : null}
      <ClosedNodes
        title="Closed, dropped and delivered earlier"
        items={view.closed}
        selectedId={selectedId}
        render={(n) => (n.type === 'situation' ? situationCard(n) : commitmentCard(n))}
      />
    </WithNodeDrawer>
  );
}

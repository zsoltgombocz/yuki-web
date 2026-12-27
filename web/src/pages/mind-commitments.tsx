import { useQuery } from '@tanstack/react-query';
import { MindHeader, MonitorError, NodeCard } from '../components/monitor-kit';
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
} from '../lib/mind2';
import { usePersonaName } from '../lib/persona-name';
import { useNow, usePeople } from '../lib/shell-data';

/*
 * Mind › Commitments: what she promised and the work she finished, on a board (open, in
 * progress, waiting, finished but not delivered, delivered in the last week), with due times in
 * plain words and stale ones flagged; and the situations of the people she knows (upcoming,
 * going on, ended: ask how it went). Every move is a `mind_transition` request.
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
  const board =
    commitments.data !== undefined ? commitmentBoard(commitments.data.items, now) : null;
  const groups = situations.data !== undefined ? situationGroups(situations.data.items) : null;
  const staleCount =
    board === null
      ? 0
      : Object.values(board)
          .flat()
          .filter((n) => staleReason(n, now) !== null).length;

  return (
    <div className="flex flex-col gap-4">
      <MindHeader
        title="Commitments"
        sub={`What ${name} promised, what she finished and what goes on in people's lives`}
      />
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
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5" aria-label="Commitments board">
            {COMMITMENT_COLUMNS.map((c) => (
              <section key={c.key} aria-label={c.label} className="flex min-w-0 flex-col gap-2">
                <h2 className="text-[13px] font-semibold">
                  {c.label}{' '}
                  <span className="font-normal text-muted tabular-nums">{board[c.key].length}</span>
                </h2>
                {board[c.key].length === 0 ? (
                  <p className="text-[12px] text-muted">Nothing here.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {board[c.key].map((n) => (
                      <NodeCard
                        key={n.id}
                        node={n}
                        now={now}
                        people={people}
                        stale={staleReason(n, now)}
                      />
                    ))}
                  </ul>
                )}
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
        <div className="grid gap-3 md:grid-cols-3" aria-label="Situations">
          {SITUATION_GROUPS.map((g) => (
            <section key={g.key} aria-label={g.label} className="flex min-w-0 flex-col gap-2">
              <h3 className="text-[13px] font-semibold">
                {g.label}{' '}
                <span className="font-normal text-muted tabular-nums">{groups[g.key].length}</span>
              </h3>
              {groups[g.key].length === 0 ? (
                <p className="text-[12px] text-muted">Nothing here.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {groups[g.key].map((n) => (
                    <NodeCard
                      key={n.id}
                      node={{ ...n, dueAt: null }}
                      now={now}
                      people={people}
                      extra={<p className="mt-1 text-[12px] text-muted">{situationTime(n, now)}</p>}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}

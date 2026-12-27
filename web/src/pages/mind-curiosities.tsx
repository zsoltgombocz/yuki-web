import { useQuery } from '@tanstack/react-query';
import { MindHeader, MonitorError, NodeCard, personName } from '../components/monitor-kit';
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
import { usePersonaName } from '../lib/persona-name';
import { useNow, usePeople } from '../lib/shell-data';

/*
 * Mind › Curiosities & results: what she wonders about (grounded in something, or not), what
 * waits for the owner, what she parked, and the results of her research with who they are for
 * ("no audience": nothing follows from it). Park, reopen, drop and close are `mind_transition`
 * requests.
 */

const QUERY = { type: 'curiosity,result', limit: 500 };

function Flags({ n, people }: { n: MindNodeItem; people: ReadonlyMap<string, string> }) {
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
      {n.groundId !== null && <span className="y-chip ml-1">grounded</span>}
    </p>
  );
}

export function MindCuriositiesPage() {
  const name = usePersonaName();
  const now = useNow(30_000);
  const people = usePeople();
  const q = useQuery({
    queryKey: mind2Keys.nodes(QUERY),
    queryFn: ({ signal }) => getJson('/api/v1/mind/nodes', mindNodeListSchema, QUERY, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const groups = q.data !== undefined ? curiosityGroups(q.data.items) : null;
  return (
    <div className="flex flex-col gap-4">
      <MindHeader
        title="Curiosities & results"
        sub={`What ${name} wonders about and what she found`}
      />
      {q.isPending ? (
        <div className="y-skeleton h-48 w-full" />
      ) : q.isError ? (
        <MonitorError error={q.error} what="Curiosities" onRetry={() => void q.refetch()} />
      ) : groups !== null ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {CURIOSITY_GROUPS.map((g) => (
            <section key={g.key} aria-label={g.label} className="flex min-w-0 flex-col gap-2">
              <h2 className="text-[13px] font-semibold">
                {g.label}{' '}
                <span className="font-normal text-muted tabular-nums">{groups[g.key].length}</span>
              </h2>
              {groups[g.key].length === 0 ? (
                <p className="text-[12px] text-muted">Nothing here.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {groups[g.key].map((n) => (
                    <NodeCard
                      key={n.id}
                      node={n}
                      now={now}
                      people={people}
                      extra={<Flags n={n} people={people} />}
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

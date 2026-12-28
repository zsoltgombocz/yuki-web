import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { RunChip } from '../components/kit/chips';
import { Segmented } from '../components/kit/controls';
import { costText } from '../components/kit/cost';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { MindHeader, MonitorError, nodeHref, personName } from '../components/monitor-kit';
import { WithNodeDrawer } from '../components/node-drawer';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import { formatDuration } from '../lib/format';
import {
  actionTitles,
  actionWords,
  mind2Keys,
  mindStepPageSchema,
  stepVerdict,
  type MindStep,
} from '../lib/mind2';
import { usePersonaName } from '../lib/persona-name';
import { useNow, usePeople } from '../lib/shell-data';

/*
 * Mind › Decisions: the last steps of her loop, newest first. Each shows the stimulus that woke
 * her, her thought, every action she chose with what the code made of it (accepted, or refused
 * with its reason code, and the outcome), its cost and time, and a link to the run.
 */

const PAGE = 50;

type WorkingSetItem = NonNullable<MindStep['workingSet']>['items'][number];

/** Working-set items as links, by title where the core sent one (else the id). */
function WorkingSetList({ label, items }: { label: string; items: readonly WorkingSetItem[] }) {
  if (items.length === 0) return null;
  return (
    <p className="break-words">
      <span className="font-semibold">{label}:</span>{' '}
      {items.map((i, k) => (
        <span key={i.id}>
          {k > 0 && ' · '}
          <Link
            to={nodeHref(i.id, i.type)}
            title={`${i.id} · ${i.score.toFixed(2)}`}
            className={(i.title ?? null) !== null ? '' : 'text-muted'}
          >
            {i.title ?? 'untitled'}
          </Link>
        </span>
      ))}
    </p>
  );
}

/** What the step saw: the working set and what was left out, folded. */
function WorkingSet({ ws }: { ws: NonNullable<MindStep['workingSet']> }) {
  return (
    <details className="mt-1 pl-[4.5rem] text-[11.5px] text-subtle">
      <summary className="cursor-pointer">
        working set {ws.items.length} · left out {ws.leftOut.length}
      </summary>
      <div className="mt-1 flex flex-col gap-0.5">
        <WorkingSetList label="Working set" items={ws.items} />
        <WorkingSetList label="Left out" items={ws.leftOut} />
      </div>
    </details>
  );
}

function StepRow({
  s,
  now,
  people,
}: {
  s: MindStep;
  now: number;
  people: ReadonlyMap<string, string>;
}) {
  const verdict = stepVerdict(s);
  return (
    <li className="border-b border-line py-3 last:border-b-0" aria-label={`Step ${String(s.id)}`}>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="w-16 text-muted tabular-nums">
          <RelTime iso={s.at} now={now} />
        </span>
        <span className="y-chip">{s.stimulus.kind.replaceAll('_', ' ')}</span>
        <span className="text-muted">priority {s.stimulus.priority}</span>
        {s.stimulus.nodeId !== null && (
          <Link
            to={nodeHref(s.stimulus.nodeId, s.stimulus.nodeType)}
            className={(s.stimulus.nodeTitle ?? null) !== null ? 'break-words' : 'text-muted'}
            title={s.stimulus.nodeId}
          >
            {s.stimulus.nodeTitle ?? 'its node'}
          </Link>
        )}
        {s.stimulus.personId !== null && (
          <span className="text-muted">about {personName(people, s.stimulus.personId)}</span>
        )}
        <span className="ml-auto flex items-center gap-2 text-muted tabular-nums">
          {s.costUsd !== null && <span>{costText(s.costUsd)}</span>}
          {s.durationMs !== null && <span>{formatDuration(s.durationMs)}</span>}
          {s.runId !== null && (
            <RunChip runId={s.runId} to={`/runs?run=${encodeURIComponent(s.runId)}`} />
          )}
        </span>
      </div>
      {s.thought !== null && (
        <p className="mt-1 pl-[4.5rem] text-[13px] break-words italic">{s.thought}</p>
      )}
      {verdict === 'none' ? (
        <p className="mt-1 pl-[4.5rem] text-[12px] text-muted">No action.</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-1 pl-[4.5rem]">
          {s.actions.map((a, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <StatusBadge
                tone={a.accepted ? 'ok' : 'bad'}
                label={a.accepted ? 'accepted' : 'refused'}
              />
              <span className="break-words">{actionWords(a.action, actionTitles(a))}</span>
              {a.reason !== null && (
                <span className="font-mono text-[11.5px] text-bad-fg">{a.reason}</span>
              )}
              {a.outcome !== null && (
                <span className="text-muted">
                  → <span className="font-mono text-[11.5px]">{a.outcome}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {s.workingSet !== null && <WorkingSet ws={s.workingSet} />}
    </li>
  );
}

export function MindDecisionsPage() {
  const name = usePersonaName();
  const now = useNow(30_000);
  const people = usePeople();
  const [params, setParams] = useSearchParams();
  const onlyRejected = params.get('rejected') === 'true';
  const query = { limit: PAGE, ...(onlyRejected ? { rejected: 'true' } : {}) };
  const q = useInfiniteQuery({
    queryKey: mind2Keys.steps(query),
    queryFn: ({ signal, pageParam }) =>
      getJson(
        '/api/v1/mind/steps',
        mindStepPageSchema,
        { ...query, cursor: pageParam ?? undefined },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: retryUnlessUnsupported,
    refetchInterval: 30_000,
  });
  const steps = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <WithNodeDrawer>
      <MindHeader
        title="Decisions"
        sub={`What woke ${name}, what she chose, and what the code let through`}
      />
      <Segmented
        label="Which steps"
        value={onlyRejected ? 'rejected' : 'all'}
        options={[
          { value: 'all', label: 'All steps' },
          { value: 'rejected', label: 'With a refused action' },
        ]}
        onChange={(v) => {
          const next = new URLSearchParams(params);
          if (v === 'rejected') next.set('rejected', 'true');
          else next.delete('rejected');
          setParams(next, { replace: true });
        }}
      />
      {q.isPending ? (
        <div className="y-skeleton h-48 w-full" />
      ) : q.isError ? (
        <MonitorError error={q.error} what="Decisions" onRetry={() => void q.refetch()} />
      ) : (
        <section className="y-card px-4" aria-label="Steps">
          {steps.length === 0 ? (
            <p className="py-4 text-[13px] text-muted">No step yet.</p>
          ) : (
            <ol>
              {steps.map((s) => (
                <StepRow key={s.id} s={s} now={now} people={people} />
              ))}
            </ol>
          )}
          {q.hasNextPage && (
            <div className="flex justify-center py-3">
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                disabled={q.isFetchingNextPage}
                onClick={() => void q.fetchNextPage()}
              >
                Load older
              </button>
            </div>
          )}
        </section>
      )}
    </WithNodeDrawer>
  );
}

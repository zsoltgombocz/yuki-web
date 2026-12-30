import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router';
import { RunChip } from '../components/kit/chips';
import { DetailDrawer } from '../components/kit/drawer';
import { costText } from '../components/kit/cost';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { EmptyCard, SkeletonRows } from '../components/kit/states';
import { MindHeader, MonitorError, nodeHref, personName } from '../components/monitor-kit';
import { WithNodeDrawer } from '../components/node-drawer';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import {
  actionSentence,
  refusalWords,
  stepBadge,
  stepMeta,
  stepTitle,
  wokeWords,
} from '../lib/decisions';
import { useDrawer, withDrawer } from '../lib/drawer';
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
import { clockTime, exactTime, groupByDay } from '../lib/time';

/*
 * Mind › Decisions: the last steps of her loop by day, newest first, each in short sentences: what
 * she chose, her thought, when and why she woke, and why the code said no. What the code made of
 * every action (accepted, or refused with its reason code, and the outcome), the cost, the time and
 * the run are folded under the row, and the whole step opens in a drawer (`?step=<id>`).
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

/** What the code made of each action: accepted or refused (its code), and the outcome. */
function ActionLines({ s }: { s: MindStep }) {
  if (stepVerdict(s) === 'none') return <p className="y-d">No action.</p>;
  return (
    <ul className="flex flex-col gap-1">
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
  );
}

/** One step as a row: what she chose in a sentence, her thought, when and why she woke. */
function StepRow({
  s,
  now,
  people,
  href,
  selected,
}: {
  s: MindStep;
  now: number;
  people: ReadonlyMap<string, string>;
  href: string;
  selected: boolean;
}) {
  const badge = stepBadge(s);
  const nameOf = (id: string): string => personName(people, id);
  return (
    <li
      className="y-row"
      aria-label={`Step ${String(s.id)}`}
      aria-current={selected ? 'true' : undefined}
    >
      <div className="y-rt">
        <Link to={href} className="y-t">
          {stepTitle(s, nameOf)}
        </Link>
        <span className="y-badge" data-tone={badge.tone === 'quiet' ? undefined : badge.tone}>
          {badge.word}
        </span>
      </div>
      {s.thought !== null && <p className="y-said break-words">“{s.thought}”</p>}
      <p className="y-m">
        <time dateTime={s.at} title={exactTime(s.at)}>
          {clockTime(s.at)}
        </time>{' '}
        · {stepMeta(s)}
      </p>
      <details className="y-fold">
        <summary>What the code made of it</summary>
        <div className="mt-2 flex flex-col gap-2 text-[12.5px]">
          <p className="flex flex-wrap items-center gap-2 text-muted">
            <span className="y-chip">{s.stimulus.kind.replaceAll('_', ' ')}</span>
            <span>priority {s.stimulus.priority}</span>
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
              <span>about {personName(people, s.stimulus.personId)}</span>
            )}
            {s.costUsd !== null && <span className="tabular-nums">{costText(s.costUsd)}</span>}
            {s.durationMs !== null && (
              <span className="tabular-nums">{formatDuration(s.durationMs)}</span>
            )}
            {s.runId !== null && (
              <RunChip runId={s.runId} to={`/runs?run=${encodeURIComponent(s.runId)}`} />
            )}
          </p>
          <ActionLines s={s} />
          {s.workingSet !== null && (
            <div className="flex flex-col gap-0.5 text-[12px] text-muted">
              <WorkingSetList label="Working set" items={s.workingSet.items} />
              <WorkingSetList label="Left out" items={s.workingSet.leftOut} />
            </div>
          )}
        </div>
      </details>
      {/* Keeps the time it happened readable for screen readers in relative words too. */}
      <span className="sr-only">
        <RelTime iso={s.at} now={now} />
      </span>
    </li>
  );
}

/** One step in its drawer: what woke her, her thought, what she chose and what the code said. */
function StepPanel({ s, people }: { s: MindStep; people: ReadonlyMap<string, string> }) {
  const badge = stepBadge(s);
  const nameOf = (id: string): string => personName(people, id);
  const title = stepTitle(s, nameOf);
  return (
    <article className="flex min-h-full flex-col" aria-label={title}>
      <header className="y-dh pr-[104px] max-md:pr-[100px]">
        <div>
          <h2 className="y-h1 text-[18px] break-words">{title}</h2>
          <div className="y-line">
            <span className="y-badge" data-tone={badge.tone === 'quiet' ? undefined : badge.tone}>
              {badge.word}
            </span>
            <span className="y-d">{exactTime(s.at)}</span>
          </div>
        </div>
      </header>
      <div className="y-db">
        <section className="y-sec">
          <h3 className="y-h2">What woke her</h3>
          <p className="y-m">
            She woke up because {wokeWords(s.stimulus.kind)}
            {s.stimulus.nodeId !== null && (
              <>
                {': '}
                <Link
                  to={nodeHref(s.stimulus.nodeId, s.stimulus.nodeType)}
                  title={s.stimulus.nodeId}
                >
                  {s.stimulus.nodeTitle ?? 'its node'}
                </Link>
              </>
            )}
            {s.stimulus.personId !== null && ` (about ${personName(people, s.stimulus.personId)})`}.
          </p>
        </section>
        {s.thought !== null && (
          <section className="y-sec">
            <h3 className="y-h2">What she thought</h3>
            <div className="y-voice">{s.thought}</div>
          </section>
        )}
        <section className="y-sec">
          <h3 className="y-h2">
            What she chose <span className="y-h2-n">{s.actions.length}</span>
          </h3>
          {s.actions.length === 0 ? (
            <p className="y-m">Nothing: she looked around and let it be.</p>
          ) : (
            <ul className="y-card overflow-hidden">
              {s.actions.map((a, i) => (
                <li key={i} className="y-row" data-tight="true">
                  <div className="y-rt">
                    <span className="break-words">{actionSentence(a, nameOf)}</span>
                    <span className="y-badge" data-tone={a.accepted ? 'ok' : 'bad'}>
                      {a.accepted ? 'chosen' : 'not allowed'}
                    </span>
                  </div>
                  {!a.accepted && a.reason !== null && (
                    <p className="y-m">{refusalWords(a.reason)}</p>
                  )}
                  {a.outcome !== null && <p className="y-d">It went: {a.outcome}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
        {s.workingSet !== null && (
          <section className="y-sec">
            <h3 className="y-h2">What she had in front of her</h3>
            <div className="flex flex-col gap-1 text-[13px]">
              <WorkingSetList label="Working set" items={s.workingSet.items} />
              <WorkingSetList label="Left out" items={s.workingSet.leftOut} />
            </div>
          </section>
        )}
        <details className="y-fold">
          <summary>Details</summary>
          <dl className="y-kv mt-3">
            <dt>Step id</dt>
            <dd className="font-mono text-[12px]">{s.id}</dd>
            <dt>Woke by</dt>
            <dd>
              {s.stimulus.kind.replaceAll('_', ' ')} · priority {s.stimulus.priority}
            </dd>
            {s.runId !== null && (
              <>
                <dt>Run</dt>
                <dd>
                  <RunChip runId={s.runId} to={`/runs?run=${encodeURIComponent(s.runId)}`} />
                </dd>
              </>
            )}
            {s.costUsd !== null && (
              <>
                <dt>Cost</dt>
                <dd className="tabular-nums">{costText(s.costUsd)}</dd>
              </>
            )}
            {s.durationMs !== null && (
              <>
                <dt>Took</dt>
                <dd className="tabular-nums">{formatDuration(s.durationMs)}</dd>
              </>
            )}
            {s.actions.some((a) => a.reason !== null) && (
              <>
                <dt>Codes</dt>
                <dd className="font-mono text-[12px]">
                  {s.actions
                    .map((a) => a.reason)
                    .filter((r): r is string => r !== null)
                    .join(' · ')}
                </dd>
              </>
            )}
          </dl>
        </details>
      </div>
      {s.runId !== null && (
        <footer className="y-df" data-sticky="true">
          <Link to={`/runs?run=${encodeURIComponent(s.runId)}`} className="y-btn">
            Open the full run
          </Link>
        </footer>
      )}
    </article>
  );
}

/** The query parameter of the step open in the drawer. */
const STEP_PARAM = 'step';

export function MindDecisionsPage() {
  const name = usePersonaName();
  const now = useNow(30_000);
  const people = usePeople();
  const location = useLocation();
  const drawer = useDrawer(STEP_PARAM);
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
  const days = groupByDay(steps, (s) => s.at, now);
  const open =
    drawer.openId !== null ? steps.find((s) => String(s.id) === drawer.openId) : undefined;
  const setRejected = (on: boolean): void => {
    const next = new URLSearchParams(params);
    if (on) next.set('rejected', 'true');
    else next.delete('rejected');
    setParams(next, { replace: true });
  };
  return (
    <WithNodeDrawer>
      <MindHeader
        title="Decisions"
        sub={`What woke ${name}, what she chose, and what the code let through.`}
      />
      <div className="y-line">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which decisions">
          <button
            type="button"
            className="y-chipbtn"
            aria-pressed={!onlyRejected}
            onClick={() => {
              setRejected(false);
            }}
          >
            Every decision
          </button>
          <button
            type="button"
            className="y-chipbtn"
            aria-pressed={onlyRejected}
            onClick={() => {
              setRejected(true);
            }}
          >
            Only refused
          </button>
        </div>
        <Link to="/heartbeats" className="y-link text-[13px] font-normal">
          Her rhythm (heartbeats)
        </Link>
      </div>
      {q.isPending ? (
        <>
          <h2 className="y-h2">Today</h2>
          <SkeletonRows rows={4} lines={3} label="Loading her decisions" />
        </>
      ) : q.isError ? (
        <MonitorError error={q.error} what="Her decisions" onRetry={() => void q.refetch()} />
      ) : steps.length === 0 ? (
        onlyRejected ? (
          <EmptyCard
            title="Nothing was refused"
            action={
              <button
                type="button"
                className="y-btn"
                onClick={() => {
                  setRejected(false);
                }}
              >
                Show every decision
              </button>
            }
          >
            Every action she chose in the loaded steps was let through.
          </EmptyCard>
        ) : (
          <EmptyCard title="No decision yet">
            When she wakes up and chooses what to do, each choice shows up here with why.
          </EmptyCard>
        )
      ) : (
        <>
          {days.map((d) => (
            <section key={d.day} className="y-sec" aria-label={d.label}>
              <h2 className="y-h2">{d.label}</h2>
              <ol className="y-card overflow-hidden" aria-label="Steps">
                {d.items.map((s) => (
                  <StepRow
                    key={s.id}
                    s={s}
                    now={now}
                    people={people}
                    href={`${location.pathname}${withDrawer(location.search, STEP_PARAM, String(s.id))}`}
                    selected={drawer.openId === String(s.id)}
                  />
                ))}
              </ol>
            </section>
          ))}
          {q.hasNextPage && (
            <div className="flex justify-center">
              <button
                type="button"
                className="y-btn"
                disabled={q.isFetchingNextPage}
                aria-busy={q.isFetchingNextPage || undefined}
                onClick={() => void q.fetchNextPage()}
              >
                Load older
              </button>
            </div>
          )}
        </>
      )}
      {drawer.openId !== null && (
        <DetailDrawer
          overlay
          label={open !== undefined ? stepTitle(open) : 'Decision'}
          crumb={open !== undefined ? stepTitle(open) : undefined}
          onClose={drawer.close}
        >
          {open !== undefined ? (
            <StepPanel s={open} people={people} />
          ) : (
            <p className="y-m p-5 pr-[104px]">
              {q.isPending
                ? 'Loading…'
                : 'This decision is not in the loaded list. Load older ones, or close this.'}
            </p>
          )}
        </DetailDrawer>
      )}
    </WithNodeDrawer>
  );
}

import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useSearchParams } from 'react-router';
import { Meter } from '../components/kit/charts';
import { LaneChip, RunChip } from '../components/kit/chips';
import { RelTime } from '../components/kit/rel-time';
import {
  AudiencePicker,
  MindHeader,
  MonitorError,
  nodeHref,
  personName,
} from '../components/monitor-kit';
import { EmptyCard, Itch, LoadFailed, SkeletonRows } from '../components/kit/states';
import { AttentionList, useNeedsYou } from '../components/needs-you';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import { formatInt } from '../lib/format';
import {
  audienceFromValue,
  audienceParams,
  audienceValue,
  mind2Keys,
  mindNodeListSchema,
  mindStateSchema,
  type AudienceChoice,
  type MindNodeItem,
  type StateBlockRecord,
} from '../lib/mind2';
import { isMindUnsupported, mindKeys, thoughtsPageSchema } from '../lib/mind';
import { pageOf } from '../lib/nav';
import { usePersonaName } from '../lib/persona-name';
import { relativeTime } from '../lib/time';
import { useNow, usePeople, usePeopleList } from '../lib/shell-data';

/*
 * Mind › Now: what waits for the owner in her mind, what is on her mind (the live nodes with the
 * highest activation), her latest thoughts in her voice, and folded under "How she sees it" the
 * State block as she saw it with her last runs (per lane and person), its sections with the rank
 * score of every item and what was left out, read for an audience.
 */

/** The State's sections, in the order she reads them. */
export const STATE_SECTIONS = [
  { key: 'with_you', label: 'With you' },
  { key: 'since', label: 'Since you last talked' },
  { key: 'me', label: 'Me' },
  { key: 'abilities', label: 'Abilities' },
] as const;

/** How many focus nodes the page shows. */
const FOCUS_SHOWN = 12;

/** One section of a State block with its items. */
export interface StateSection {
  key: string;
  label: string;
  items: StateBlockRecord['items'];
}

/** The State's items by section (an unknown section goes last, as "other"). */
export function stateSections(b: Pick<StateBlockRecord, 'items'>): StateSection[] {
  const known: string[] = STATE_SECTIONS.map((s) => s.key);
  const out: StateSection[] = STATE_SECTIONS.map((s) => ({
    key: s.key,
    label: s.label,
    items: b.items.filter((i) => i.section === s.key),
  }));
  const other = b.items.filter((i) => i.section === null || !known.includes(i.section));
  if (other.length > 0) out.push({ key: 'other', label: 'Other', items: other });
  return out.filter((s) => s.items.length > 0);
}

/** The focus: live nodes by activation, highest first. */
export function focusNodes(nodes: readonly MindNodeItem[], n = FOCUS_SHOWN): MindNodeItem[] {
  return nodes
    .filter((x) => x.activation !== null && x.activation > 0)
    .sort((a, b) => (b.activation ?? 0) - (a.activation ?? 0))
    .slice(0, n);
}

function ScoreRow({
  id,
  score,
  max,
  title,
  type,
}: {
  id: string;
  score: number | null;
  max: number;
  title: string | undefined;
  type: string | null | undefined;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_5rem_3rem] items-center gap-2 text-[12.5px]">
      <Link to={nodeHref(id, type)} className="truncate">
        {title ?? (
          <span className="text-muted" title={id}>
            a node without a title
          </span>
        )}
      </Link>
      <Meter
        fill={score === null || max <= 0 ? 0 : score / max}
        tone="ok"
        label={`rank score ${score === null ? 'none' : score.toFixed(2)}`}
      />
      <span className="text-right text-muted tabular-nums">
        {score === null ? '—' : score.toFixed(2)}
      </span>
    </li>
  );
}

function StateBlockView({
  b,
  now,
  titles,
  people,
}: {
  b: StateBlockRecord;
  now: number;
  titles: ReadonlyMap<string, string>;
  people: ReadonlyMap<string, string>;
}) {
  const max = Math.max(
    0,
    ...b.items.map((i) => i.score ?? 0),
    ...b.leftOut.map((i) => i.score ?? 0),
  );
  return (
    <section
      className="border-t border-line px-4 py-4"
      aria-label={`State for ${b.laneName ?? b.kind}`}
    >
      <header className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="y-chip">{b.kind}</span>
        {b.lane !== null && <LaneChip lane={b.lane} laneName={b.laneName ?? b.lane} />}
        {b.personId !== null && (
          <span className="text-muted">with {personName(people, b.personId)}</span>
        )}
        <span className="text-muted tabular-nums">{formatInt(b.tokens)} tokens</span>
        {b.visibility.kind === 'private' && (
          <span className="y-badge" data-tone="warn" data-dot="false">
            private
          </span>
        )}
        <span className="ml-auto text-muted">
          <RelTime iso={b.at} now={now} />
        </span>
        <RunChip runId={b.runId} to={`/runs?run=${encodeURIComponent(b.runId)}`} />
      </header>
      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <pre className="max-h-[28rem] overflow-auto rounded-lg bg-raised p-3 text-[12px] leading-relaxed whitespace-pre-wrap">
          {b.text}
        </pre>
        <div className="flex flex-col gap-3">
          {stateSections(b).map((s) => (
            <div key={s.key}>
              <h3 className="y-h3 mb-1">
                {s.label} <span className="tabular-nums">{s.items.length}</span>
              </h3>
              <ul className="flex flex-col gap-1">
                {s.items.map((i) => (
                  <ScoreRow
                    key={i.id}
                    id={i.id}
                    score={i.score}
                    max={max}
                    title={i.title ?? titles.get(i.id)}
                    type={i.type}
                  />
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h3 className="y-h3 mb-1">
              Left out <span className="tabular-nums">{b.leftOut.length}</span>
            </h3>
            {b.leftOut.length === 0 ? (
              <p className="text-[12px] text-muted">Nothing was left out.</p>
            ) : (
              <ul className="flex flex-col gap-1 opacity-75">
                {b.leftOut.map((i) => (
                  <ScoreRow
                    key={i.id}
                    id={i.id}
                    score={i.score}
                    max={max}
                    title={i.title ?? titles.get(i.id)}
                    type={i.type}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Mind › Now. Old graph links (`/mind?node=…`) lead to Explore. */
export function MindNowPage() {
  const name = usePersonaName();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const people = usePeople();
  const list = usePeopleList();
  const needsYou = useNeedsYou();
  const choice: AudienceChoice = audienceFromValue(params.get('as'));
  const q = audienceParams(choice);
  const state = useQuery({
    queryKey: mind2Keys.state(q),
    queryFn: ({ signal }) => getJson('/api/v1/mind/state', mindStateSchema, q, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 30_000,
  });
  const nodeQuery = { phase: 'active', limit: 300, ...q };
  const nodes = useQuery({
    queryKey: mind2Keys.nodes(nodeQuery),
    queryFn: ({ signal }) => getJson('/api/v1/mind/nodes', mindNodeListSchema, nodeQuery, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  // The same read as Live's last thought (shared by its key).
  const thoughts = useQuery({
    queryKey: mindKeys.thoughts,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/thoughts', thoughtsPageSchema, { limit: 50 }, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
  });

  if (params.has('node') || params.has('tab') || params.has('view'))
    return <Navigate to={`/mind/explore?${params.toString()}`} replace />;

  const titles = new Map((nodes.data?.items ?? []).map((n) => [n.id, n.title]));
  const focus = focusNodes(nodes.data?.items ?? []);
  const pickerPeople = (list.data?.items ?? []).map((p) => ({ id: p.id, name: p.name }));
  const mindItems = needsYou.filter((i) => pageOf(i.to) === '/mind');
  const latest = (thoughts.data?.items ?? []).slice(0, 4);

  return (
    <div className="flex max-w-[1360px] flex-col gap-7">
      <MindHeader
        title="Now"
        sub={`What is on ${name}'s mind, and what she was given to think with.`}
      />

      <section className="y-sec" aria-label="Needs you">
        <h2 className="y-h2">
          Needs you {mindItems.length > 0 && <span className="y-h2-n">{mindItems.length}</span>}
        </h2>
        {mindItems.length === 0 ? (
          <EmptyCard title="Nothing waits for you">
            Promises to decide, her questions to you and what she cannot do yet show up here.
          </EmptyCard>
        ) : (
          <AttentionList items={mindItems} />
        )}
      </section>

      <div className="y-two">
        <section className="y-sec" aria-label="Focus">
          <h2 className="y-h2">On her mind</h2>
          {nodes.isPending ? (
            <SkeletonRows rows={5} label="Loading what is on her mind" />
          ) : nodes.isError ? (
            <MonitorError
              error={nodes.error}
              what="What is on her mind"
              onRetry={() => void nodes.refetch()}
            />
          ) : focus.length === 0 ? (
            <EmptyCard title="Her mind is quiet">
              Nothing is active in her mind right now. After a few conversations she picks her own
              questions, projects and habits; they show up here.
            </EmptyCard>
          ) : (
            <>
              <ul className="y-card overflow-hidden" aria-label="Focus">
                {focus.map((n) => (
                  <li key={n.id} className="y-row" data-tight="true" aria-label={n.title}>
                    <div className="y-rt">
                      <Link to={nodeHref(n.id, n.type)} className="y-t">
                        {n.title}
                      </Link>
                      <Itch level={Math.ceil((n.activation ?? 0) * 5)} />
                    </div>
                    <p className="y-m">
                      {n.type} · {n.status.replaceAll('_', ' ')} · changed{' '}
                      <RelTime iso={n.updatedAt} now={now} />
                    </p>
                  </li>
                ))}
              </ul>
              <p className="y-d">More bars: it is more on her mind right now.</p>
            </>
          )}
        </section>

        <section className="y-sec" aria-label="Her latest thoughts">
          <h2 className="y-h2">
            Her latest thoughts
            <Link to="/mind/explore" className="y-link ml-auto text-[13px] font-normal">
              Explore
            </Link>
          </h2>
          {thoughts.isPending ? (
            <SkeletonRows rows={3} lines={2} label="Loading her thoughts" />
          ) : thoughts.isError ? (
            isMindUnsupported(thoughts.error) ? (
              <EmptyCard title="No thoughts here">Her thoughts need a newer yuki-core.</EmptyCard>
            ) : (
              <LoadFailed
                what="Her thoughts"
                error={thoughts.error}
                onRetry={() => void thoughts.refetch()}
              />
            )
          ) : latest.length === 0 ? (
            <EmptyCard title="No thoughts yet" />
          ) : (
            <ul className="flex flex-col gap-2.5">
              {latest.map((t) => (
                <li key={t.id} className="y-voice">
                  <p className="line-clamp-5">{t.text}</p>
                  <footer className="y-voice-foot">
                    <span>{relativeTime(t.ts, now)}</span>
                    {t.visibility.kind === 'private' && <span>private</span>}
                  </footer>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <details className="y-card y-fold" aria-label="How she sees it">
        <summary>How she sees it</summary>
        <div className="flex flex-col gap-2 border-t border-line px-4 py-3">
          <p className="y-m">
            What she had in front of her when she last thought, in her order, with the score of each
            item and what was left out this time.
          </p>
          <div className="y-line">
            <AudiencePicker
              value={choice}
              people={pickerPeople}
              onChange={(c) => {
                const next = new URLSearchParams(params);
                const v = audienceValue(c);
                if (v === '') next.delete('as');
                else next.set('as', v);
                setParams(next, { replace: true });
              }}
            />
            <span className="y-d">
              {choice.kind === 'owner'
                ? 'Everything, as only you may see it.'
                : choice.kind === 'public'
                  ? 'Only what a public channel may show.'
                  : `What a DM with ${personName(people, choice.personId)} may show.`}
            </span>
          </div>
        </div>
        {state.isPending ? (
          <SkeletonRows rows={2} lines={3} card={false} label="Loading the State" />
        ) : state.isError ? (
          <div className="border-t border-line p-4">
            <MonitorError
              error={state.error}
              what="The State view"
              onRetry={() => void state.refetch()}
            />
          </div>
        ) : !state.data.available ? (
          <p className="y-m border-t border-line px-4 py-3">
            Run traces are off, so no State block can be shown. Turn on traces in Settings to see
            what she was given.
          </p>
        ) : state.data.items.length === 0 ? (
          <p className="y-m border-t border-line px-4 py-3">
            No State block in the last 7 days for this audience.
          </p>
        ) : (
          state.data.items.map((b) => (
            <StateBlockView key={b.runId} b={b} now={now} titles={titles} people={people} />
          ))
        )}
      </details>
    </div>
  );
}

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
import { Card } from '../components/right-now';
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
import { usePersonaName } from '../lib/persona-name';
import { useNow, usePeople, usePeopleList } from '../lib/shell-data';

/*
 * Mind › Now: the State block as she saw it with her last runs (per lane and person), its
 * sections with the rank score of every item and what was left out, read for an audience; and
 * her focus: the live nodes with the highest activation.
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
    <section className="y-card p-4" aria-label={`State for ${b.laneName ?? b.kind}`}>
      <header className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="y-chip">{b.kind}</span>
        {b.lane !== null && <LaneChip lane={b.lane} laneName={b.laneName ?? b.lane} />}
        {b.personId !== null && (
          <span className="text-muted">with {personName(people, b.personId)}</span>
        )}
        <span className="text-muted tabular-nums">{formatInt(b.tokens)} tokens</span>
        {b.visibility.kind === 'private' && <span className="y-chip">private</span>}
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
              <h3 className="mb-1 text-[12px] font-semibold text-muted">
                {s.label} <span className="font-normal tabular-nums">{s.items.length}</span>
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
            <h3 className="mb-1 text-[12px] font-semibold text-muted">
              Left out <span className="font-normal tabular-nums">{b.leftOut.length}</span>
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

  if (params.has('node') || params.has('tab') || params.has('view'))
    return <Navigate to={`/mind/explore?${params.toString()}`} replace />;

  const titles = new Map((nodes.data?.items ?? []).map((n) => [n.id, n.title]));
  const focus = focusNodes(nodes.data?.items ?? []);
  const maxActivation = Math.max(0, ...focus.map((n) => n.activation ?? 0));
  const pickerPeople = (list.data?.items ?? []).map((p) => ({ id: p.id, name: p.name }));

  return (
    <div className="flex flex-col gap-4">
      <MindHeader title="Now" sub={`What ${name} sees: the State she was given, and her focus`} />
      <div className="flex flex-wrap items-center gap-2">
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
        <span className="text-[12px] text-muted">
          {choice.kind === 'owner'
            ? 'Everything, as only you may see it.'
            : choice.kind === 'public'
              ? 'Only what a public channel may show.'
              : `What a DM with ${personName(people, choice.personId)} may show.`}
        </span>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {state.isPending ? (
            <div className="y-skeleton h-64 w-full" />
          ) : state.isError ? (
            <MonitorError
              error={state.error}
              what="The State view"
              onRetry={() => void state.refetch()}
            />
          ) : !state.data.available ? (
            <section className="y-card p-4 text-[13px] text-muted">
              Run traces are off, so no State block can be shown. Turn on traces in Settings to see
              what she was given.
            </section>
          ) : state.data.items.length === 0 ? (
            <section className="y-card p-4 text-[13px] text-muted">
              No State block in the last 7 days for this audience.
            </section>
          ) : (
            state.data.items.map((b) => (
              <StateBlockView key={b.runId} b={b} now={now} titles={titles} people={people} />
            ))
          )}
        </div>
        <Card title="Focus" sub="Live nodes by activation">
          {nodes.isPending ? (
            <div className="y-skeleton h-32 w-full" />
          ) : nodes.isError ? (
            <MonitorError error={nodes.error} what="Focus" onRetry={() => void nodes.refetch()} />
          ) : focus.length === 0 ? (
            <p className="text-[13px] text-muted">Nothing is active in her mind right now.</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Focus">
              {focus.map((n) => (
                <li key={n.id} className="text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={nodeHref(n.id, n.type)} className="truncate">
                      {n.title}
                    </Link>
                    <span className="y-chip shrink-0">{n.type}</span>
                  </div>
                  <Meter
                    fill={maxActivation > 0 ? (n.activation ?? 0) / maxActivation : 0}
                    tone="ok"
                    label={`activation ${(n.activation ?? 0).toFixed(2)}`}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

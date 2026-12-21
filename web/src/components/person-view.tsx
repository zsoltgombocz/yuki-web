import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { memoryKindLabel, memoryPagePath } from '../lib/memories';
import { outreachInfo, type MemoryItem, type PersonDetail } from '../lib/people';
import { sortThreads, threadTiming } from '../lib/person-page';
import { kindInfo, runHeadline, type People } from '../lib/runs';
import { exactTime, relativeTime } from '../lib/time';
import { formatUsd } from '../lib/format';
import { Avatar, NodeChip } from './kit/chips';
import { KindIcon } from './kit/kind-icon';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { PersonPagesCard } from './person-page-card';
import { PromiseItem, type Filed } from './promise-item';

/*
 * One person as Yuki knows them: who they are to her (outreach, last DM, last heard), her own
 * page about them, what is open between them (threads with running activities first, promises
 * with Close and Drop, curiosities), what she keeps about them (facts, the newest 50), the mind
 * nodes about them and the latest runs with them. Every name and text is rendered as React text.
 */

function Section({
  title,
  count,
  children,
  empty,
}: {
  title: string;
  count: number;
  children: ReactNode;
  empty: string;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="y-card-title flex items-center gap-2">
        {title}
        <span className="font-normal text-muted tabular-nums">{count}</span>
      </h3>
      {count === 0 ? <p className="text-[12.5px] text-subtle">{empty}</p> : children}
    </section>
  );
}

/** A memory as a compact row linking to the Memory drawer. */
function MemoryLine({ m, now }: { m: MemoryItem; now: number }) {
  const timing = threadTiming(m, now);
  return (
    <li>
      <Link
        to={memoryPagePath(m.id)}
        className="flex items-start gap-3 rounded-lg px-2 py-1.5 hover:bg-hover"
        aria-label={`${memoryKindLabel(m.kind)}: ${m.title ?? m.content}`}
      >
        <span className="min-w-0 flex-1 text-[13px] leading-snug">
          {m.title !== null && m.title.trim() !== '' && (
            <span className="block font-medium">{m.title}</span>
          )}
          <span className="line-clamp-2 break-words text-muted">{m.content}</span>
          {timing !== null && (
            <span
              className={`mt-0.5 block text-[11.5px] ${timing.state === 'running' ? 'font-medium text-brand-fg' : 'text-subtle'}`}
              title={exactTime(timing.endsAt)}
            >
              {timing.label}
            </span>
          )}
        </span>
        <span className="shrink-0 text-[11.5px] text-subtle tabular-nums">
          {relativeTime(m.updatedAt, now)}
        </span>
      </Link>
    </li>
  );
}

/** The person's header: name, owner badge, outreach and the last contact times. */
export function PersonHeader({ detail, now }: { detail: PersonDetail; now: number }) {
  const p = detail.person;
  const o = outreachInfo(p.outreach);
  return (
    <header className="flex items-start gap-3">
      <Avatar name={p.name} size="md" />
      <div className="min-w-0 flex-1">
        <h2 className="flex flex-wrap items-center gap-2 text-[18px] font-semibold tracking-tight">
          <span className="break-words">{p.name}</span>
          {p.isOwner && <StatusBadge tone="run" label="owner" />}
          <StatusBadge tone={o.tone} label={o.label} title={o.title} />
        </h2>
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-muted">
          <span>
            Last DM {p.lastDmAt === null ? 'never' : <RelTime iso={p.lastDmAt} now={now} />}
          </span>
          <span>
            Last heard{' '}
            {p.lastHeardAt === null ? 'never' : <RelTime iso={p.lastHeardAt} now={now} />}
          </span>
          <span className="font-mono text-[11.5px] text-subtle">{p.id}</span>
        </p>
      </div>
    </header>
  );
}

/** The person's page body (the drawer and the full page show the same). */
export function PersonDetailView({
  detail,
  now,
  name,
  people,
  runHref,
}: {
  detail: PersonDetail;
  now: number;
  /** The persona's name. */
  name: string;
  people: People;
  /** Where a run opens (the run drawer). */
  runHref: (runId: string) => string;
}) {
  const [filed, setFiled] = useState<Filed[]>([]);
  const facts = detail.facts.slice(0, 50);
  return (
    <div className="flex flex-col gap-5">
      <PersonHeader detail={detail} now={now} />

      <PersonPagesCard pages={detail.pages} now={now} />

      <Section title="Open threads" count={detail.threads.length} empty="Nothing open with them.">
        <ul className="-mx-2 flex flex-col">
          {sortThreads(detail.threads, now).map((m) => (
            <MemoryLine key={m.id} m={m} now={now} />
          ))}
        </ul>
      </Section>

      <Section
        title="Promises"
        count={detail.promises.length}
        empty={`${name} has promised them nothing that is still open.`}
      >
        <ul className="flex flex-col gap-3">
          {detail.promises.map((p) => (
            <PromiseItem
              key={p.id}
              promise={p}
              now={now}
              name={name}
              runHref={runHref}
              filed={filed.find((f) => f.promiseId === p.id)}
              onFiled={(f) => {
                setFiled((prev) => [f, ...prev.filter((x) => x.promiseId !== f.promiseId)]);
              }}
            />
          ))}
        </ul>
      </Section>

      <Section
        title="Curiosities"
        count={detail.curiosities.length}
        empty="Nothing she wonders about them yet."
      >
        <ul className="-mx-2 flex flex-col">
          {detail.curiosities.map((m) => (
            <MemoryLine key={m.id} m={m} now={now} />
          ))}
        </ul>
      </Section>

      <Section title="Facts" count={facts.length} empty="She keeps no facts about them yet.">
        <ul className="-mx-2 flex flex-col">
          {facts.map((m) => (
            <MemoryLine key={m.id} m={m} now={now} />
          ))}
        </ul>
        {detail.person.counts.facts > facts.length && (
          <Link
            to={`/memory?kind=person_fact&person=${encodeURIComponent(detail.person.id)}`}
            className="text-[12.5px] text-brand-fg hover:underline"
          >
            All {detail.person.counts.facts} facts in Memory →
          </Link>
        )}
      </Section>

      <Section
        title="In her mind"
        count={detail.mindNodes.length}
        empty="No mind nodes are about them."
      >
        <div className="flex flex-wrap gap-1.5">
          {detail.mindNodes.map((n) => (
            <NodeChip key={n.id} id={n.id} title={n.title} type={n.type} />
          ))}
        </div>
      </Section>

      <Section title="Recent runs" count={detail.runs.length} empty="No runs with them yet.">
        <ul className="-mx-2 flex flex-col">
          {detail.runs.map((r) => (
            <li key={r.runId}>
              <Link
                to={runHref(r.runId)}
                className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-hover"
              >
                <KindIcon icon={kindInfo(r.kind).icon} className="size-4 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  {runHeadline(r, people)}
                </span>
                <StatusBadge word={r.outcome} />
                <span className="w-14 shrink-0 text-right text-[11.5px] text-muted tabular-nums">
                  {formatUsd(r.costUsd)}
                </span>
                <span className="w-20 shrink-0 text-right text-[11.5px] text-subtle tabular-nums">
                  {relativeTime(r.startedAt, now)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

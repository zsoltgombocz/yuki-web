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
import { IconLock } from './icons';
import { ForgetMemory, PersonActions, usePersonRequest } from './person-actions';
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
    <section aria-label={title} className="y-sec">
      <h3 className="y-h2">
        {title} <span className="y-h2-n">{count}</span>
      </h3>
      {count === 0 ? <p className="y-m">{empty}</p> : children}
    </section>
  );
}

/** A private memory's lock badge (private facts come from private messages). */
function PrivateBadge() {
  return (
    <span className="y-badge inline-flex items-center gap-1" data-tone="warn" data-dot="false">
      <IconLock className="size-3 shrink-0" />
      private
    </span>
  );
}

/** A memory as a compact row linking to the Memory drawer. */
function MemoryLine({ m, now, action }: { m: MemoryItem; now: number; action?: ReactNode }) {
  const timing = threadTiming(m, now);
  const hasTitle = m.title !== null && m.title.trim() !== '';
  return (
    <div className="y-row" data-tight="true" data-go="true">
      <div className="y-rt">
        <Link
          to={memoryPagePath(m.id)}
          className="text-[13.5px] break-words text-fg hover:text-brand-fg"
          aria-label={`${memoryKindLabel(m.kind)}: ${m.title ?? m.content}`}
        >
          {hasTitle ? (
            <>
              <span className="block font-medium">{m.title}</span>
              <span className="line-clamp-2 text-muted">{m.content}</span>
            </>
          ) : (
            <span className="line-clamp-2">{m.content}</span>
          )}
        </Link>
        {m.visibility.kind === 'private' && <PrivateBadge />}
        <span className="y-d shrink-0 tabular-nums">{relativeTime(m.updatedAt, now)}</span>
      </div>
      {action !== undefined && <div className="y-acts">{action}</div>}
      {timing !== null && (
        <span
          className={`text-[12px] ${timing.state === 'running' ? 'font-medium text-brand-fg' : 'text-subtle'}`}
          title={exactTime(timing.endsAt)}
        >
          {timing.label}
        </span>
      )}
    </div>
  );
}

/** "last DM 3 h ago · last heard today" for the person's head. */
function contactLine(detail: PersonDetail, now: number): ReactNode {
  const p = detail.person;
  return (
    <span className="y-d">
      last DM {p.lastDmAt === null ? 'never' : <RelTime iso={p.lastDmAt} now={now} />}
      {' · '}
      last heard {p.lastHeardAt === null ? 'never' : <RelTime iso={p.lastHeardAt} now={now} />}
    </span>
  );
}

/** The person's head (the drawer's head): name, owner and outreach badges, the last contacts. */
export function PersonHeader({ detail, now }: { detail: PersonDetail; now: number }) {
  const p = detail.person;
  const o = outreachInfo(p.outreach);
  return (
    <header className="y-dh pr-[104px] max-md:pr-[100px]">
      <Avatar name={p.name} size="md" />
      <div>
        <h2 className="y-h1 text-[18px] break-words">{p.name}</h2>
        <div className="y-line">
          {p.isOwner && <StatusBadge tone="run" label="owner" />}
          <StatusBadge tone={o.tone} label={o.label} title={o.title} />
          {contactLine(detail, now)}
        </div>
      </div>
    </header>
  );
}

/**
 * The person's page (the drawer and the full page show the same): the head, then what is live
 * now (`nowCard`), her page about them, what is open between them, what she remembers, her mind,
 * the latest runs and the details folded; the foot opens every memory about them.
 */
export function PersonDetailView({
  detail,
  now,
  name,
  people,
  runHref,
  nowCard,
  actions = false,
}: {
  detail: PersonDetail;
  now: number;
  /** The persona's name. */
  name: string;
  people: People;
  /** Where a run opens (the run drawer). */
  runHref: (runId: string) => string;
  /** What is live between them now (the Now section), above the rest. */
  nowCard?: ReactNode;
  /** The core takes rename, forget and forget-a-memory (contract 2.43.0). */
  actions?: boolean;
}) {
  const [filed, setFiled] = useState<Filed[]>([]);
  const forget = usePersonRequest();
  const facts = detail.facts.slice(0, 50);
  const p = detail.person;
  const openCount = detail.threads.length + detail.promises.length + detail.curiosities.length;
  return (
    <>
      <PersonHeader detail={detail} now={now} />
      <div className="y-db">
        {nowCard}

        <PersonPagesCard pages={detail.pages} now={now} />

        <Section
          title="What is open between them"
          count={openCount}
          empty="Nothing open with them."
        >
          {detail.threads.length > 0 && (
            <div className="y-card" aria-label="Open threads">
              <p className="y-grp">Open threads</p>
              {sortThreads(detail.threads, now).map((m) => (
                <MemoryLine key={m.id} m={m} now={now} />
              ))}
            </div>
          )}
          {detail.promises.length > 0 && (
            <div className="flex flex-col gap-2" aria-label="Promises">
              <h4 className="y-h3">
                Promises <span className="tabular-nums">{detail.promises.length}</span>
              </h4>
              <ul className="flex flex-col gap-3">
                {detail.promises.map((pr) => (
                  <PromiseItem
                    key={pr.id}
                    promise={pr}
                    now={now}
                    name={name}
                    runHref={runHref}
                    filed={filed.find((f) => f.promiseId === pr.id)}
                    onFiled={(f) => {
                      setFiled((prev) => [f, ...prev.filter((x) => x.promiseId !== f.promiseId)]);
                    }}
                  />
                ))}
              </ul>
            </div>
          )}
          {detail.curiosities.length > 0 && (
            <div className="y-card" aria-label="Curiosities">
              <p className="y-grp">What she wonders about them</p>
              {detail.curiosities.map((m) => (
                <MemoryLine key={m.id} m={m} now={now} />
              ))}
            </div>
          )}
        </Section>

        <Section
          title="What she remembers"
          count={facts.length}
          empty="She keeps no facts about them yet."
        >
          {forget.status}
          {forget.failed}
          <div className="y-card">
            {facts.map((m) => (
              <MemoryLine
                key={m.id}
                m={m}
                now={now}
                {...(actions
                  ? {
                      action: (
                        <ForgetMemory
                          id={m.id}
                          busy={forget.file.isPending}
                          onFile={(path, body) => {
                            forget.file.mutate({ path, body });
                          }}
                        />
                      ),
                    }
                  : {})}
              />
            ))}
          </div>
          {facts.some((m) => m.visibility.kind === 'private') && (
            <p className="y-m">
              Private facts come from private messages. She never uses them in public.
            </p>
          )}
          {p.counts.facts > facts.length && (
            <Link
              to={`/memory?kind=person_fact&person=${encodeURIComponent(p.id)}`}
              className="y-link text-[13px]"
            >
              All {p.counts.facts} facts in Memory →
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

        <Section
          title="Recent conversations"
          count={detail.runs.length}
          empty="No runs with them yet."
        >
          <div className="y-card">
            {detail.runs.map((r) => (
              <div key={r.runId} className="y-row" data-tight="true" data-go="true">
                <div className="y-rt">
                  <Link
                    to={runHref(r.runId)}
                    className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium text-fg hover:text-brand-fg"
                  >
                    <KindIcon icon={kindInfo(r.kind).icon} className="size-4 shrink-0 text-muted" />
                    <span className="truncate">{runHeadline(r, people)}</span>
                  </Link>
                  <StatusBadge word={r.outcome} />
                </div>
                <p className="y-d y-dots flex flex-wrap gap-x-2">
                  <span>{relativeTime(r.startedAt, now)}</span>
                  <span className="tabular-nums">{formatUsd(r.costUsd)}</span>
                </p>
              </div>
            ))}
          </div>
        </Section>

        {actions && <PersonActions personId={p.id} name={p.name} isOwner={p.isOwner} />}

        <details className="y-fold">
          <summary>Details</summary>
          <dl className="y-kv mt-3">
            <dt>Person id</dt>
            <dd>
              <span className="font-mono text-[12px] break-all">{p.id}</span>
            </dd>
            <dt>Mind nodes</dt>
            <dd className="tabular-nums">{p.mindNodes}</dd>
          </dl>
        </details>
      </div>
      <footer className="y-df">
        <Link to={`/memory?person=${encodeURIComponent(p.id)}`} className="y-btn">
          Open all memories about {p.name}
        </Link>
      </footer>
    </>
  );
}

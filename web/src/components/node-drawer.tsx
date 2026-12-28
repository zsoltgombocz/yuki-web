import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError, getJson } from '../lib/api';
import { useDrawer } from '../lib/drawer';
import { mindKeys, mindNodeDetailSchema, shortDateTime, type MindEvent } from '../lib/mind';
import { dueWords, nodeMoves, type MindNodeItem, type MindNodeList } from '../lib/mind2';
import { askIsOpen, heldUpBy, waitsFor } from '../lib/monitor-actions';
import { NODE_PARAM } from '../lib/node-links';
import { useNow, usePeople } from '../lib/shell-data';
import { AskActions } from './ask-actions';
import { Collapsible } from './kit/details-block';
import { DetailDrawer } from './kit/drawer';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { NodeMoves, personName, useNodeLink } from './monitor-kit';
import { TextBlock } from './text';
import { ErrorState } from './ui';

/*
 * One node of her mind in a drawer beside its list (`?node=<id>` on the Mind pages): what it is,
 * what the owner can do now (answer or drop a question, the moves its status allows), what it
 * holds up or waits for, and, folded under Details, its id, history and runs. Every text is the
 * model's: rendered as React text only.
 */

/** The node as the lists read it (with `allowed`, due time, people), from any loaded list. */
export function cachedNodeItem(qc: QueryClient, id: string): MindNodeItem | undefined {
  for (const [, data] of qc.getQueriesData<MindNodeList>({ queryKey: ['mind2', 'nodes'] })) {
    const hit = data?.items.find((n) => n.id === id);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function useDetail(id: string) {
  return useQuery({
    queryKey: mindKeys.node(id),
    queryFn: ({ signal }) =>
      getJson(`/api/v1/mind/nodes/${encodeURIComponent(id)}`, mindNodeDetailSchema, {}, signal),
    retry: 1,
  });
}

/** A linked node by its title (read on demand), opening its drawer. */
function NodeTitleLink({ id }: { id: string }) {
  const q = useDetail(id);
  const link = useNodeLink();
  const n = q.data?.node;
  return (
    <Link to={link(id, n?.type)} className="text-brand-fg hover:underline">
      {n?.title ?? (q.isPending ? '…' : 'a node no longer here')}
    </Link>
  );
}

/** One change in a line: when, what moved, why. */
function EventLine({ e }: { e: MindEvent }) {
  const status = typeof e.data.status === 'string' ? e.data.status : null;
  const prev =
    typeof e.data.prev === 'object' && e.data.prev !== null && 'status' in e.data.prev
      ? (e.data.prev as { status?: unknown }).status
      : undefined;
  const what =
    status !== null
      ? `${typeof prev === 'string' ? `${prev.replaceAll('_', ' ')} → ` : ''}${status.replaceAll('_', ' ')}`
      : e.type.replaceAll('_', ' ');
  const reason = typeof e.data.reason === 'string' ? e.data.reason : null;
  return (
    <li className="flex flex-col gap-0.5 border-b border-line py-1.5 last:border-b-0">
      <span className="flex flex-wrap gap-2 text-[12px]">
        <time dateTime={e.ts} className="text-muted tabular-nums">
          {shortDateTime(e.ts)}
        </time>
        <span>{what}</span>
      </span>
      {reason !== null && reason !== '' && (
        <span className="text-[12px] break-words text-muted">{reason}</span>
      )}
    </li>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/** One node's drawer content. */
export function NodePanel({ id }: { id: string }) {
  const qc = useQueryClient();
  const now = useNow(30_000);
  const people = usePeople();
  const q = useDetail(id);
  if (q.isPending) return <div className="y-skeleton h-48 w-full" aria-label="Loading the node" />;
  if (q.isError)
    return q.error instanceof ApiError && q.error.status === 404 ? (
      <p className="text-[13px] text-muted">This is no longer in her mind.</p>
    ) : (
      <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    );
  const n = q.data.node;
  const item = cachedNodeItem(qc, id);
  const why = typeof n.data.why === 'string' ? n.data.why : null;
  const answer = typeof n.data.answer === 'string' ? n.data.answer : null;
  const holds = n.type === 'ask' ? heldUpBy(n.id, q.data.edges, n.data) : [];
  const waits = n.type === 'commitment' ? waitsFor(n.id, q.data.edges) : [];
  const personIds =
    item?.people.map((p) => p.personId) ?? (n.personId !== null ? [n.personId] : []);
  const events = [...q.data.events].sort((a, b) => b.id - a.id).slice(0, 30);
  // The list's `allowed` only while the list saw the status the detail has.
  const current = item?.status === n.status ? item : undefined;
  const moveNode: MindNodeItem = { ...nodeItemOf(n), ...current };
  return (
    <article className="flex flex-col gap-4" aria-label={n.title}>
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="y-chip">{n.type}</span>
          <StatusBadge word={n.status} label={n.status.replaceAll('_', ' ')} />
          {n.visibility.kind === 'private' && (
            <span
              className="y-chip"
              title={`Private to ${n.visibility.audience.map((p) => personName(people, p)).join(', ')}`}
            >
              private
            </span>
          )}
        </div>
        <h2 className="text-[17px] font-semibold break-words">{n.title}</h2>
        {n.body !== '' && n.body !== n.title && (
          <TextBlock text={n.body} maxChars={600} className="text-[13px]" />
        )}
        {why !== null && why !== '' && (
          <p className="text-[13px] break-words text-muted">
            <span className="font-medium text-fg">Why she asks: </span>
            {why}
          </p>
        )}
        {answer !== null && answer !== '' && (
          <p className="text-[13px] break-words">
            <span className="font-medium">Your answer: </span>
            {answer}
          </p>
        )}
      </header>

      {n.type === 'ask' ? (
        askIsOpen(n.status) && <AskActions key={n.id} askId={n.id} answerOpen />
      ) : (
        <NodeMoves key={`${n.id}:${n.status}`} node={moveNode} moves={nodeMoves(moveNode)} />
      )}

      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
        {item?.dueAt !== null && item?.dueAt !== undefined && (
          <Row label="Due">{dueWords(item.dueAt, now)}</Row>
        )}
        {personIds.length > 0 && (
          <Row label="People">{personIds.map((p) => personName(people, p)).join(', ')}</Row>
        )}
        {holds.length > 0 && (
          <Row label="Holds up">
            <span className="flex flex-col gap-0.5">
              {holds.map((h) => (
                <NodeTitleLink key={h} id={h} />
              ))}
            </span>
          </Row>
        )}
        {waits.length > 0 && (
          <Row label="Waits for">
            <span className="flex flex-col gap-0.5">
              {waits.map((w) => (
                <NodeTitleLink key={w} id={w} />
              ))}
            </span>
          </Row>
        )}
        <Row label="Changed">
          <RelTime iso={n.updatedAt} now={now} />
        </Row>
      </dl>

      <section className="border-t border-line">
        <Collapsible title="Details" note={`${String(q.data.events.length)} changes`}>
          <div className="flex flex-col gap-3 text-[12.5px]">
            <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5">
              <Row label="Id">
                <span className="font-mono text-[11.5px] break-all">{n.id}</span>
              </Row>
              <Row label="Created">
                <time dateTime={n.createdAt}>{shortDateTime(n.createdAt)}</time>
              </Row>
              {n.origin !== '' && <Row label="Origin">{n.origin.replaceAll('_', ' ')}</Row>}
              {q.data.runs.length > 0 && (
                <Row label="Runs">
                  <span className="flex flex-wrap gap-x-2">
                    {q.data.runs.map((r) => (
                      <Link
                        key={r.runId}
                        to={`/runs/${encodeURIComponent(r.runId)}`}
                        className="text-brand-fg hover:underline"
                      >
                        {shortDateTime(r.at)}
                      </Link>
                    ))}
                  </span>
                </Row>
              )}
            </dl>
            {events.length > 0 && (
              <ol aria-label="Changes">
                {events.map((e) => (
                  <EventLine key={e.id} e={e} />
                ))}
              </ol>
            )}
            <Link
              to={`/mind/explore?${NODE_PARAM}=${encodeURIComponent(n.id)}`}
              className="text-brand-fg hover:underline"
            >
              Open in the graph (every change, with Undo)
            </Link>
          </div>
        </Collapsible>
      </section>
    </article>
  );
}

/** The list fields a node's detail has, for the moves (the cached list item adds the rest). */
function nodeItemOf(n: {
  id: string;
  type: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  visibility: MindNodeItem['visibility'];
}): MindNodeItem {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    status: n.status,
    phase: null,
    score: null,
    activation: null,
    dueAt: null,
    endsAt: null,
    deliveredAt: null,
    groundId: null,
    people: [],
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    visibility: n.visibility,
  };
}

/**
 * A Mind page with the node drawer: the page's content on the left and, while `?node=` names a
 * node, its drawer on the right (over the page on a narrow screen). Esc or Close removes the
 * parameter; the browser's back button closes it too.
 */
export function WithNodeDrawer({ children }: { children: ReactNode }) {
  const drawer = useDrawer(NODE_PARAM);
  const open = drawer.openId !== null;
  return (
    <div className={`grid gap-5 ${open ? 'xl:grid-cols-[minmax(0,1fr)_minmax(380px,520px)]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      {drawer.openId !== null && (
        <DetailDrawer label="Details of the selected item" onClose={drawer.close}>
          <NodePanel key={drawer.openId} id={drawer.openId} />
        </DetailDrawer>
      )}
    </div>
  );
}

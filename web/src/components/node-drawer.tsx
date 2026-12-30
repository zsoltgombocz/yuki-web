import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError, getJson } from '../lib/api';
import { useNameCrumb } from '../lib/crumb';
import { useDrawer } from '../lib/drawer';
import { mindKeys, mindNodeDetailSchema, shortDateTime, type MindEvent } from '../lib/mind';
import { dueWords, nodeMoves, type MindNodeItem, type MindNodeList } from '../lib/mind2';
import { askIsOpen, heldUpBy, waitsFor } from '../lib/monitor-actions';
import { NODE_PARAM } from '../lib/node-links';
import { useNow, usePeople } from '../lib/shell-data';
import { AskActions } from './ask-actions';
import { DetailDrawer } from './kit/drawer';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { NodeMoves, personName, useNodeLink } from './monitor-kit';
import { TextBlock } from './text';
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';

/*
 * One node of her mind in a drawer over its list (`?node=<id>` on the Mind pages): what it is in
 * her words, what the owner can do now (answer or drop a question; the moves its status allows in
 * the sticky foot), what it holds up or waits for, its history, and, folded under Details, its id
 * and runs. Every text is the model's: rendered as React text only.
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

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/** One change as a history line: when, what moved, why. */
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
    <li>
      <time dateTime={e.ts} className="tabular-nums">
        {shortDateTime(e.ts)}
      </time>
      <span className="min-w-0 break-words">
        {what}
        {reason !== null && reason !== '' && <span className="block text-muted">{reason}</span>}
      </span>
    </li>
  );
}

/** One node's drawer content: its head, its body and (when it has moves) a sticky foot. */
export function NodePanel({ id }: { id: string }) {
  const qc = useQueryClient();
  const now = useNow(30_000);
  const people = usePeople();
  const q = useDetail(id);
  useNameCrumb(q.data?.node.title);
  if (q.isPending)
    return (
      <div className="p-5 pr-[104px]">
        <SkeletonRows rows={3} label="Loading the node" />
      </div>
    );
  if (q.isError)
    return (
      <div className="p-5 pr-[104px]">
        {q.error instanceof ApiError && q.error.status === 404 ? (
          <EmptyCard title="This is no longer in her mind">
            It was merged, archived or removed since the link was made.
          </EmptyCard>
        ) : (
          <LoadFailed what="This item" error={q.error} onRetry={() => void q.refetch()} />
        )}
      </div>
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
  const moves = n.type === 'ask' ? [] : nodeMoves(moveNode);
  const due = item?.dueAt ?? null;
  return (
    <article className="flex min-h-full flex-col" aria-label={n.title}>
      <header className="y-dh pr-[104px] max-md:pr-[100px]">
        <div>
          <h2 className="y-h1 text-[18px] break-words">{n.title}</h2>
          <div className="y-line">
            <StatusBadge word={n.status} label={n.status.replaceAll('_', ' ')} />
            <span className="y-d">
              {n.type} · changed <RelTime iso={n.updatedAt} now={now} />
            </span>
            {n.visibility.kind === 'private' && (
              <span
                className="y-badge"
                data-tone="warn"
                data-dot="false"
                title={`Private to ${n.visibility.audience.map((p) => personName(people, p)).join(', ')}`}
              >
                private
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="y-db">
        {n.body !== '' && n.body !== n.title && (
          <section className="y-sec">
            <h3 className="y-h2">In her words</h3>
            <div className="y-voice">
              <TextBlock text={n.body} maxChars={600} prose />
            </div>
          </section>
        )}
        {why !== null && why !== '' && (
          <section className="y-sec">
            <h3 className="y-h2">Why she asks</h3>
            <p className="break-words">{why}</p>
          </section>
        )}
        {answer !== null && answer !== '' && (
          <section className="y-sec">
            <h3 className="y-h2">Your answer</h3>
            <p className="break-words">{answer}</p>
          </section>
        )}
        {n.type === 'ask' && askIsOpen(n.status) && (
          <section className="y-sec">
            <h3 className="y-h2">Answer her</h3>
            <AskActions key={n.id} askId={n.id} answerOpen />
          </section>
        )}

        {(due !== null || personIds.length > 0 || holds.length > 0 || waits.length > 0) && (
          <section className="y-sec">
            <h3 className="y-h2">Connected to</h3>
            <dl className="y-kv">
              {due !== null && <Row label="Due">{dueWords(due, now)}</Row>}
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
            </dl>
          </section>
        )}

        {events.length > 0 && (
          <section className="y-sec">
            <h3 className="y-h2">
              History <span className="y-h2-n">{q.data.events.length}</span>
            </h3>
            <ol className="y-hist" aria-label="Changes">
              {events.map((e) => (
                <EventLine key={e.id} e={e} />
              ))}
            </ol>
          </section>
        )}

        <details className="y-fold">
          <summary>Details</summary>
          <dl className="y-kv mt-3">
            <Row label="Id">
              <span className="font-mono text-[12px] break-all">{n.id}</span>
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
          <Link
            to={`/mind/explore?${NODE_PARAM}=${encodeURIComponent(n.id)}`}
            className="y-link mt-3 inline-block text-[13px]"
          >
            Open in the graph (every change, with Undo)
          </Link>
        </details>
      </div>

      {moves.length > 0 && (
        <footer className="y-df" data-sticky="true">
          <NodeMoves key={`${n.id}:${n.status}`} node={moveNode} moves={moves} />
        </footer>
      )}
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
 * A Mind page with the node drawer: the page's content and, while `?node=` names a node, its
 * drawer over the page (a full-height panel over a shade). Esc, the shade or Close removes the
 * parameter; the browser's back button closes it too.
 */
export function WithNodeDrawer({ children }: { children: ReactNode }) {
  const drawer = useDrawer(NODE_PARAM);
  return (
    <div className="flex max-w-[1360px] flex-col gap-7">
      {children}
      {drawer.openId !== null && (
        <DetailDrawer overlay label="Details of the selected item" onClose={drawer.close}>
          <NodePanel key={drawer.openId} id={drawer.openId} />
        </DetailDrawer>
      )}
    </div>
  );
}

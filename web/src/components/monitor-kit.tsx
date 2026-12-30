import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isRouteUnsupported } from '../lib/core-support';
import {
  audienceFromValue,
  audienceValue,
  dueWords,
  mind2Keys,
  MONITOR_MIN_CORE,
  nodeMoves,
  type AudienceChoice,
  type MindNodeItem,
  type NodeMove,
} from '../lib/mind2';
import { withDrawer } from '../lib/drawer';
import { MONITOR_PATHS, transitionBody } from '../lib/monitor-actions';
import { NODE_PARAM, nodeHref, nodePagePath } from '../lib/node-links';
import { createdSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { reviewPhase } from '../lib/productions';
import { useAdminRequest } from './admin-requests';
import { Select } from './kit/controls';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { EmptyCard, LoadFailed } from './kit/states';
import { useNeedsYou } from './use-needs-you';
import { ErrorState } from './ui';

/*
 * The pieces the monitor pages share: the Mind sub-navigation, the audience picker, a node row
 * with its due time, stale flag and moves, and the hook that files a monitor request and follows
 * it to root's answer. Every title is the model's: rendered as React text only.
 */

/** The Mind pages, in the order of the sub-navigation. */
export const MIND_PAGES = [
  { to: '/mind', label: 'Now', end: true },
  { to: '/mind/commitments', label: 'Commitments' },
  { to: '/mind/curiosities', label: 'Curiosities & results' },
  { to: '/mind/capabilities', label: 'Capabilities' },
  { to: '/mind/decisions', label: 'Decisions' },
  { to: '/mind/explore', label: 'Explore' },
] as const;

/** How many waiting items each Mind tab has (the page an item opens on). */
export function mindTabCounts(items: readonly { to: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) {
    const path = i.to.split(/[?#]/)[0] ?? '';
    const tab = MIND_PAGES.find((p) => p.to !== '/mind' && path === p.to);
    if (tab !== undefined) out[tab.to] = (out[tab.to] ?? 0) + 1;
  }
  return out;
}

/** The Mind sub-navigation (a row of tabs under the page title), each with what waits there. */
export function MindTabs() {
  const counts = mindTabCounts(useNeedsYou());
  return (
    <nav aria-label="Mind pages" className="y-tabs">
      {MIND_PAGES.map((p) => {
        const n = counts[p.to];
        return (
          <NavLink
            key={p.to}
            to={p.to}
            end={'end' in p}
            className="y-tab"
            aria-label={n !== undefined ? `${p.label} (${String(n)} waiting for you)` : undefined}
          >
            {p.label}
            {n !== undefined && <i aria-hidden="true">{n}</i>}
          </NavLink>
        );
      })}
    </nav>
  );
}

/** The Mind pages' head: the title, what Mind is, the tabs, and what this tab shows. */
export function MindHeader({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Mind</h1>
          <p className="y-sub">What she cares about, what she promised, and why she does things.</p>
        </div>
      </div>
      <MindTabs />
      <p className="y-m">
        <span className="sr-only">{title}: </span>
        {sub}
      </p>
    </div>
  );
}

/** What a page says when the core has no monitor routes yet. */
export function MonitorUnsupported({ what }: { what: string }) {
  return (
    <EmptyCard title={`${what} needs a newer yuki-core`}>
      It needs {MONITOR_MIN_CORE}. Update yuki-core to use it here.
    </EmptyCard>
  );
}

/** A query's error: the "needs a newer core" note for a missing route, else the error. */
export function MonitorError({
  error,
  what,
  onRetry,
}: {
  error: unknown;
  what: string;
  onRetry: () => void;
}) {
  if (isRouteUnsupported(error)) return <MonitorUnsupported what={what} />;
  return <LoadFailed what={what} error={error} onRetry={onRetry} />;
}

/** The audience picker: everything (owner), the public, or one person. */
export function AudiencePicker({
  value,
  people,
  onChange,
}: {
  value: AudienceChoice;
  people: readonly { id: string; name: string }[];
  onChange: (c: AudienceChoice) => void;
}) {
  const options = [
    { value: '', label: 'Everything (you)' },
    { value: 'public', label: 'Public' },
    ...people.map((p) => ({ value: `p:${p.id}`, label: p.name })),
  ];
  return (
    <Select
      label="Seen as"
      value={audienceValue(value)}
      options={options}
      onChange={(v) => {
        onChange(audienceFromValue(v));
      }}
    />
  );
}

/**
 * Files monitor requests and follows the latest to root's answer; when it is done (or refused),
 * the monitor reads are fetched again.
 */
export function useMonitorRequest() {
  const auth = useAuth();
  const qc = useQueryClient();
  const [filed, setFiled] = useState<string | null>(null);
  const request = useAdminRequest(filed);
  const mutation = useMutation({
    mutationFn: (v: { path: string; body: unknown }) =>
      postJson(v.path, v.body, createdSchema, auth.csrfToken).then(({ id }) => id),
    onSuccess: (id) => {
      setFiled(id);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const phase = reviewPhase({
    sending: mutation.isPending,
    filed: filed !== null,
    request: request.data,
  });
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (filed === null || (phase !== 'done' && phase !== 'refused')) return;
    if (handled.current === filed) return;
    handled.current = filed;
    void qc.invalidateQueries({ queryKey: mind2Keys.all });
    // A node's drawer reads its detail: it moved too.
    void qc.invalidateQueries({ queryKey: ['mind', 'node'] });
  }, [phase, filed, qc]);
  return {
    send: (path: string, body: unknown) => {
      mutation.mutate({ path, body });
    },
    mutation,
    filed,
    request,
    phase,
    busy: phase === 'sending' || phase === 'waiting',
  };
}
export type MonitorRequest = ReturnType<typeof useMonitorRequest>;

/** The status line of the latest monitor request. */
export function MonitorRequestStatus({ req }: { req: MonitorRequest }) {
  if (req.mutation.isError) return <ErrorState error={req.mutation.error} />;
  if (req.filed === null) return req.phase === 'sending' ? <SendingBanner /> : null;
  if (req.request.isError)
    return <ErrorState error={req.request.error} onRetry={() => void req.request.refetch()} />;
  if (req.request.data === undefined) return <SendingBanner />;
  return <RequestStatusBanner request={req.request.data} />;
}

/** The moves of a node as small buttons; a move that ends the node asks to confirm first. */
export function NodeMoves({ node, moves }: { node: MindNodeItem; moves?: readonly NodeMove[] }) {
  const req = useMonitorRequest();
  const [confirm, setConfirm] = useState<NodeMove | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const list = moves ?? nodeMoves(node);
  if (list.length === 0) return null;
  const send = (m: NodeMove): void => {
    setConfirm(null);
    setSent(m.to);
    req.send(MONITOR_PATHS.transition, transitionBody(node.id, m.to, node.status));
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="y-acts">
        {confirm === null ? (
          list.map((m, i) => (
            <button
              key={m.to}
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant={i === 0 && m.confirm !== true ? undefined : 'ghost'}
              disabled={req.busy}
              aria-busy={(req.busy && sent === m.to) || undefined}
              onClick={() => {
                if (m.confirm === true) setConfirm(m);
                else send(m);
              }}
            >
              {m.label}
            </button>
          ))
        ) : (
          <>
            <span className="y-m">{confirm.label}: sure? It cannot be brought back here.</span>
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="danger-fill"
              onClick={() => {
                send(confirm);
              }}
            >
              Yes, {confirm.label.toLowerCase()}
            </button>
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="ghost"
              onClick={() => {
                setConfirm(null);
              }}
            >
              Cancel
            </button>
          </>
        )}
      </div>
      <MonitorRequestStatus req={req} />
    </div>
  );
}

export { nodeHref };

/**
 * The link of a node from where the owner is: on the page that lists it, the same page with the
 * node's drawer open (filters kept); elsewhere its page with the drawer open.
 */
export function useNodeLink(): (id: string, type?: string | null) => string {
  const location = useLocation();
  return (id, type) =>
    nodePagePath(type) === location.pathname
      ? `${location.pathname}${withDrawer(location.search, NODE_PARAM, id)}`
      : nodeHref(id, type);
}

/** A person's name from the shared map, else the id. */
export function personName(people: ReadonlyMap<string, string>, id: string): string {
  return people.get(id) ?? id;
}

/**
 * One node as a card: title (opens its drawer), status, due time, people, stale flag, moves. The
 * node open in the drawer is marked and scrolled into view.
 */
export function NodeCard({
  node,
  now,
  people,
  stale,
  extra,
  moves = true,
  actions,
  badge,
}: {
  node: MindNodeItem;
  now: number;
  people: ReadonlyMap<string, string>;
  stale?: string | null;
  extra?: ReactNode;
  moves?: boolean;
  /** Shown instead of the status moves (a question's Answer and Not needed). */
  actions?: ReactNode;
  /** Shown beside the status badge (how much a question itches her). */
  badge?: ReactNode;
}) {
  const link = useNodeLink();
  const location = useLocation();
  const selected = new URLSearchParams(location.search).get(NODE_PARAM) === node.id;
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = ref.current;
    // jsdom has no scrollIntoView.
    if (selected && el !== null && typeof el.scrollIntoView === 'function')
      el.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <li
      ref={ref}
      className="y-row scroll-mt-20"
      aria-label={node.title}
      aria-current={selected ? 'true' : undefined}
    >
      <div className="y-rt">
        <Link to={link(node.id, node.type)} className="y-t">
          {node.title}
        </Link>
        {badge}
        {stale !== null && stale !== undefined ? (
          <span className="y-badge" data-tone="warn">
            needs a look
          </span>
        ) : (
          <StatusBadge word={node.status} label={node.status.replaceAll('_', ' ')} />
        )}
      </div>
      <p className="y-m y-dots flex flex-wrap gap-x-2 gap-y-0.5">
        {node.type !== 'commitment' && <span>{node.type}</span>}
        {node.dueAt !== null && <span>{dueWords(node.dueAt, now)}</span>}
        {node.people
          .filter((p) => p.role !== 'about' || node.type !== 'fact')
          .map((p) => (
            <span key={`${p.personId}:${p.role}`}>
              {p.role === 'owed_to' ? 'for' : p.role} {personName(people, p.personId)}
            </span>
          ))}
        <span>
          changed <RelTime iso={node.updatedAt} now={now} />
        </span>
        {node.visibility.kind === 'private' && (
          <span className="y-badge" data-tone="warn" data-dot="false">
            private
          </span>
        )}
      </p>
      {stale !== null && stale !== undefined && (
        <p className="text-[12.5px] font-medium text-warn-fg">Stale: {stale}</p>
      )}
      {extra}
      {actions !== undefined ? actions : moves && <NodeMoves node={node} />}
    </li>
  );
}

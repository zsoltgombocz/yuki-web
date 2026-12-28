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

/** The Mind sub-navigation (a row of tabs under the page title). */
export function MindTabs() {
  return (
    <nav aria-label="Mind pages" className="mb-4 flex flex-wrap gap-1 border-b border-line">
      {MIND_PAGES.map((p) => (
        <NavLink
          key={p.to}
          to={p.to}
          end={'end' in p}
          className={({ isActive }) =>
            `-mb-px border-b-2 px-3 py-2 text-[13px] ${
              isActive
                ? 'border-brand font-semibold text-fg'
                : 'border-transparent text-muted hover:text-fg'
            }`
          }
        >
          {p.label}
        </NavLink>
      ))}
    </nav>
  );
}

/** The page's heading with the Mind tabs under it. */
export function MindHeader({ title, sub }: { title: string; sub: string }) {
  return (
    <div>
      <h1 className="text-[22px] font-semibold tracking-tight">Mind</h1>
      <p className="mt-0.5 mb-3 text-[13px] text-muted">
        <span className="font-semibold text-fg">{title}</span> · {sub}
      </p>
      <MindTabs />
    </div>
  );
}

/** What a page says when the core has no monitor routes yet. */
export function MonitorUnsupported({ what }: { what: string }) {
  return (
    <section className="y-card p-4">
      <p className="text-[13px] text-muted">
        {what} needs {MONITOR_MIN_CORE}. Update yuki-core to use it here.
      </p>
    </section>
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
  return <ErrorState error={error} onRetry={onRetry} />;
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
  const list = moves ?? nodeMoves(node);
  if (list.length === 0) return null;
  const send = (m: NodeMove): void => {
    setConfirm(null);
    req.send(MONITOR_PATHS.transition, transitionBody(node.id, m.to, node.status));
  };
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {confirm === null ? (
          list.map((m) => (
            <button
              key={m.to}
              type="button"
              className="y-btn"
              data-size="sm"
              disabled={req.busy}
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
            <span className="text-[12px] text-muted">{confirm.label}: sure?</span>
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="danger"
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
}: {
  node: MindNodeItem;
  now: number;
  people: ReadonlyMap<string, string>;
  stale?: string | null;
  extra?: ReactNode;
  moves?: boolean;
  /** Shown instead of the status moves (a question's Answer and Not needed). */
  actions?: ReactNode;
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
      className={`rounded-lg border p-3 ${
        selected
          ? 'border-brand bg-raised'
          : stale !== null && stale !== undefined
            ? 'border-warn/60'
            : 'border-line'
      }`}
      aria-label={node.title}
      aria-current={selected ? 'true' : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <Link to={link(node.id, node.type)} className="min-w-0 text-[13px] font-medium break-words">
          {node.title}
        </Link>
        <StatusBadge word={node.status} label={node.status.replaceAll('_', ' ')} />
      </div>
      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-muted">
        {node.type !== 'commitment' && <span className="y-chip">{node.type}</span>}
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
        {node.visibility.kind === 'private' && <span className="y-chip">private</span>}
      </div>
      {stale !== null && stale !== undefined && (
        <p className="mt-1 text-[12px] font-semibold text-warn-fg">Stale: {stale}</p>
      )}
      {extra}
      {actions !== undefined ? actions : moves && <NodeMoves node={node} />}
    </li>
  );
}

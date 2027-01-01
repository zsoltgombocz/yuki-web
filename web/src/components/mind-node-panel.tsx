import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  mindKeys,
  mindNodeDetailSchema,
  type MindNode,
  type MindNodeDetail,
  type MindStepNode,
} from '../lib/mind';
import { mind2Keys, nodeMoves } from '../lib/mind2';
import { isClosed, kindOf, KIND_LABEL, type MapKind } from '../lib/mind-map';
import { MONITOR_PATHS, transitionBody } from '../lib/monitor-actions';
import { createdSchema } from '../lib/persona';
import { useNow } from '../lib/shell-data';
import { PersonPanel } from '../pages/people';
import { IconClose } from './icons';
import { KindIcon } from './mind-map-view';
import { useMonitorRequest } from './monitor-kit';

/*
 * One drawer per node of the map: what it is and its state, its title, her words in her bubble,
 * what she found, how she got here (the questions it grew from; a loop's rewordings folded), what
 * it is connected to, the details folded, and at the foot its one or two moves. A person opens
 * their own page here (privacy, rename, forget). On a phone it is a sheet from the bottom that
 * pulls up to the full height. Everything written by the model is React text only.
 */

const shortDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** The state word after the kind ("open", "asked 31 times", "done"). */
function stateWord(node: MindNode, loop: MindNodeDetail['loop']): string {
  if (loop !== undefined) return `asked ${String(loop.count)} times`;
  return node.status.replaceAll('_', ' ');
}

/** One step of "How she got here". */
function Step({ s, line, current = false }: { s: MindStepNode; line: string; current?: boolean }) {
  return (
    <li className={current ? 'cur' : ''}>
      <p className="y-chain-t">{s.title}</p>
      {line !== '' && <p className="y-m">{line}</p>}
    </li>
  );
}

/** How she got here: the path, a loop's rewordings folded, then this node. */
function HowShe({ detail, workingOn }: { detail: MindNodeDetail; workingOn: boolean }) {
  const n = detail.node;
  const path = detail.path ?? [];
  const members = detail.loop?.members ?? [];
  // A loop without a path starts from its first asking.
  const first = path.length === 0 ? members[0] : undefined;
  const rewordings = members.filter((m) => m.id !== n.id && m.id !== first?.id);
  if (path.length === 0 && first === undefined) return null;
  const current: MindStepNode = {
    id: n.id,
    type: n.type,
    title: n.title,
    status: n.status,
    createdAt: n.createdAt,
    found: null,
  };
  const line = (s: MindStepNode): string =>
    `${shortDate(s.createdAt)}${s.found !== null ? ` · Found: ${s.found}` : ''}`;
  return (
    <section className="flex flex-col gap-3" aria-label="How she got here">
      <h3 className="y-mnode-h">How she got here</h3>
      <ol className="y-chain">
        {path.map((s) => (
          <Step key={s.id} s={s} line={line(s)} />
        ))}
        {first !== undefined && <Step s={first} line={line(first)} />}
        {rewordings.length > 0 && (
          <li className="many">
            <details>
              <summary>
                {rewordings.length === 1
                  ? '1 rewording'
                  : `${String(rewordings.length)} rewordings`}
                , nothing new
              </summary>
              <ul>
                {[...rewordings].reverse().map((m) => (
                  <li key={m.id}>
                    <time dateTime={m.createdAt}>{shortDate(m.createdAt)}</time>
                    <span>{m.title}</span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        )}
        <Step
          s={current}
          current
          line={
            workingOn
              ? 'Reading about it now'
              : isClosed(n.status)
                ? `${n.status.replaceAll('_', ' ')} · ${shortDate(n.lastTouchedAt)}`
                : `Open since ${shortDate(n.createdAt)}`
          }
        />
      </ol>
    </section>
  );
}

/** The foot: the node's one or two moves, or, for a loop, dropping every open asking at once. */
function Moves({ detail }: { detail: MindNodeDetail }) {
  const auth = useAuth();
  const qc = useQueryClient();
  const req = useMonitorRequest();
  const [bulk, setBulk] = useState<{ sent: number; of: number; failed: boolean } | null>(null);
  const n = detail.node;
  const moves = nodeMoves({ type: n.type, status: n.status }).slice(0, 2);
  const open = (detail.loop?.members ?? []).filter((m) => !isClosed(m.status));
  const dropLoop = async (): Promise<void> => {
    setBulk({ sent: 0, of: open.length, failed: false });
    // One request per open asking, one after another, so root takes them in order.
    for (let i = 0; i < open.length; i++) {
      const m = open[i];
      if (m === undefined) continue;
      try {
        await postJson(
          MONITOR_PATHS.transition,
          transitionBody(m.id, 'dropped', m.status, 'The same question again'),
          createdSchema,
          auth.csrfToken,
        );
        setBulk({ sent: i + 1, of: open.length, failed: false });
      } catch {
        setBulk({ sent: i, of: open.length, failed: true });
        return;
      }
    }
    void qc.invalidateQueries({ queryKey: mindKeys.graph });
    void qc.invalidateQueries({ queryKey: mind2Keys.all });
  };
  if (bulk !== null)
    return (
      <p className={`y-m ${bulk.failed ? 'text-bad-fg' : ''}`} role="status">
        {bulk.failed
          ? `Stopped after ${String(bulk.sent)} of ${String(bulk.of)}: try again.`
          : bulk.sent < bulk.of
            ? `Sending… ${String(bulk.sent)} of ${String(bulk.of)}`
            : 'Sent. She drops them within a minute.'}
      </p>
    );
  if (req.phase !== 'idle')
    return (
      <p className={`y-m ${req.phase === 'refused' ? 'text-bad-fg' : ''}`} role="status">
        {req.phase === 'done' ? 'Done.' : req.phase === 'refused' ? 'Didn’t work.' : 'Sending…'}
      </p>
    );
  const loopMoves = detail.loop !== undefined && open.length > 1;
  if (!loopMoves && moves.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {loopMoves && (
        <button
          type="button"
          className="y-btn"
          onClick={() => {
            void dropLoop();
          }}
        >
          Drop the loop
        </button>
      )}
      {moves
        .filter((m) => !(loopMoves && m.to === 'dropped'))
        .map((m, i) => (
          <button
            key={m.to}
            type="button"
            className="y-btn"
            data-variant={i === 0 && !loopMoves ? undefined : 'ghost'}
            onClick={() => {
              req.send(MONITOR_PATHS.transition, transitionBody(n.id, m.to, n.status));
            }}
          >
            {m.to === 'parked' ? 'Park it' : m.label}
          </button>
        ))}
    </div>
  );
}

/** What a node is connected to, each one opening its own drawer. */
function Connected({
  detail,
  nodes,
  personName,
  onOpen,
}: {
  detail: MindNodeDetail;
  nodes: ReadonlyMap<string, MindNode>;
  personName: (id: string) => string | null;
  onOpen: (id: string) => void;
}) {
  const n = detail.node;
  const ids = new Set<string>();
  for (const e of detail.edges) ids.add(e.from === n.id ? e.to : e.from);
  ids.delete(n.id);
  const items: { id: string; kind: MapKind; title: string }[] = [];
  for (const id of ids) {
    const m = nodes.get(id);
    const kind = m !== undefined ? kindOf(m.type) : null;
    if (m !== undefined && kind !== null) items.push({ id, kind, title: m.title });
  }
  if (n.personId !== null) {
    const name = personName(n.personId);
    if (name !== null) items.push({ id: `person:${n.personId}`, kind: 'people', title: name });
  }
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Connected to">
      <h3 className="y-mnode-h">Connected to</h3>
      <ul className="y-mnode-links">
        {items.slice(0, 12).map((i) => (
          <li key={i.id}>
            <button
              type="button"
              data-kind={i.kind}
              onClick={() => {
                onOpen(i.id);
              }}
            >
              <KindIcon kind={i.kind} className="size-4" />
              <span>{i.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The drawer of one node (or person) of the map. */
export function MindNodePanel({
  id,
  nodes,
  workingOn,
  personName,
  onOpen,
  onClose,
}: {
  id: string;
  nodes: ReadonlyMap<string, MindNode>;
  workingOn: string | null;
  personName: (id: string) => string | null;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const now = useNow(60_000);
  const [full, setFull] = useState(false);
  const person = id.startsWith('person:') ? id.slice('person:'.length) : null;
  const detail = useQuery({
    queryKey: mindKeys.node(id),
    queryFn: ({ signal }) =>
      getJson(`/api/v1/mind/nodes/${encodeURIComponent(id)}`, mindNodeDetailSchema, {}, signal),
    enabled: person === null,
    retry: 1,
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const d = detail.data;
  const kind = d !== undefined ? kindOf(d.node.type) : null;
  const said =
    d?.thoughts[0]?.text ??
    (d !== undefined && d.node.body !== '' && d.node.body !== d.node.title ? d.node.body : null);
  const found =
    d !== undefined && typeof d.node.data.answer === 'string' ? d.node.data.answer : null;
  return (
    <aside className="y-mnode" data-full={full ? 'true' : undefined} aria-label="Node">
      <button
        type="button"
        className="y-mnode-grab"
        aria-label={full ? 'Show less' : 'Show all'}
        onClick={() => {
          setFull(!full);
        }}
      />
      <header className="y-mnode-head">
        <div className="min-w-0">
          {person === null ? (
            <>
              <p className="y-mnode-kind" data-kind={kind ?? undefined}>
                {kind !== null && <KindIcon kind={kind} className="size-3.5" />}
                {d !== undefined
                  ? `${kind !== null ? KIND_LABEL[kind].one : d.node.type} · ${stateWord(d.node, d.loop)}`
                  : ' '}
              </p>
              <h2 className="y-mnode-title">
                {d?.node.title ?? nodes.get(id)?.title ?? 'Loading…'}
              </h2>
            </>
          ) : (
            <p className="y-mnode-kind" data-kind="people">
              <KindIcon kind="people" className="size-3.5" />
              Person
            </p>
          )}
        </div>
        <button type="button" className="y-icon-btn" aria-label="Close" onClick={onClose}>
          <IconClose className="size-4" />
        </button>
      </header>
      {person !== null ? (
        <div className="y-mnode-body">
          <PersonPanel id={person} now={now} />
        </div>
      ) : (
        <>
          <div className="y-mnode-body">
            {detail.isError && <p className="y-m">This node could not be read.</p>}
            {d !== undefined && (
              <>
                {said !== null && <p className="y-wsay">{said}</p>}
                {found !== null && (
                  <section className="flex flex-col gap-1.5" aria-label="She found">
                    <h3 className="y-mnode-h">She found</h3>
                    <p className="text-[14px] leading-relaxed">{found}</p>
                  </section>
                )}
                <HowShe detail={d} workingOn={workingOn === d.node.id} />
                <Connected detail={d} nodes={nodes} personName={personName} onOpen={onOpen} />
                <details className="y-sfold">
                  <summary>
                    <span className="flex-1">Details</span>
                  </summary>
                  <dl className="y-wkv y-sfold-b">
                    <dt>Id</dt>
                    <dd className="font-mono text-[12px] break-all">{d.node.id}</dd>
                    <dt>Type</dt>
                    <dd>{d.node.type}</dd>
                    <dt>Status</dt>
                    <dd>{d.node.status}</dd>
                    {d.node.score !== null && (
                      <>
                        <dt>Score</dt>
                        <dd>{d.node.score.toFixed(2)}</dd>
                      </>
                    )}
                    <dt>Created</dt>
                    <dd>{new Date(d.node.createdAt).toLocaleString('en-GB')}</dd>
                    <dt>Last moved</dt>
                    <dd>{new Date(d.node.lastTouchedAt).toLocaleString('en-GB')}</dd>
                    <dt>Runs</dt>
                    <dd>{d.runs.length}</dd>
                    <dt>Seen by</dt>
                    <dd>{d.node.visibility.kind === 'public' ? 'everyone' : 'private'}</dd>
                  </dl>
                </details>
              </>
            )}
          </div>
          {d !== undefined && (
            <footer className="y-mnode-foot">
              <Moves detail={d} />
            </footer>
          )}
        </>
      )}
    </aside>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router';
import {
  IconAlert,
  IconArrowRight,
  IconClock,
  IconClose,
  IconLock,
  IconRefresh,
  IconSearch,
  IconSparkle,
} from '../components/icons';
import { KindIcon } from '../components/mind-map-view';
import { MindNodePanel } from '../components/mind-node-panel';
import { useMonitorRequest } from '../components/monitor-kit';
import { getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isMindUnsupported, mindGraphSchema, mindKeys, mindNodeDetailSchema } from '../lib/mind';
import { mind2Keys, mindStimuliSchema } from '../lib/mind2';
import {
  arcPath,
  dotPaths,
  dotsOf,
  fitIslands,
  foundOutByDay,
  islandOfNode,
  islandsOf,
  litIslands,
  liveFlags,
  MAP_KIND,
  mindMapKey,
  mindMapSchema,
  openStuck,
  phoneIslands,
  placeIslands,
  stuckMoves,
  topicNodes,
  topicTree,
  treeFlag,
  type Island,
  type IslandNode,
  type MindMapData,
  type PlacedIsland,
  type SavedSpots,
  type StuckMove,
} from '../lib/mind-islands';
import { findInMind, isClosed, workingOnOf } from '../lib/mind-map';
import { MONITOR_PATHS, transitionBody } from '../lib/monitor-actions';
import { NODE_PARAM } from '../lib/node-links';
import { createdSchema } from '../lib/persona';
import { useStatus } from '../lib/persona-name';
import { useNow, usePeopleList } from '../lib/shell-data';
import { MindMapPage } from './mind-map';

/*
 * Mind: her topics as islands of dots (one per node), About you and Loose findings apart, arrows
 * where one topic grew out of another. An island opens its tree; a node opens its drawer. Found
 * out and Stuck are lists in the drawer's place that dim the other islands; Stuck's moves happen
 * in place. Find reaches every node. A core without `GET /mind/map` gets the earlier map.
 */

const SPOTS_KEY = 'yuki.mind.islands';
const PHONE = 760;
const DRAWER = 440;

function readSpots(): SavedSpots {
  try {
    const raw = window.localStorage.getItem(SPOTS_KEY);
    if (raw === null) return {};
    const v: unknown = JSON.parse(raw);
    return v !== null && typeof v === 'object' ? (v as SavedSpots) : {};
  } catch {
    return {};
  }
}

function writeSpots(s: SavedSpots): void {
  try {
    window.localStorage.setItem(SPOTS_KEY, JSON.stringify(s));
  } catch {
    // Private mode or a full store: the islands are placed again next time.
  }
}

/** The size of an element, kept up to date. */
function useSize(): [(el: HTMLDivElement | null) => void, { w: number; h: number }] {
  const [size, setSize] = useState({ w: 1240, h: 820 });
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    if (el === null) return;
    const measure = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      ro.current = new ResizeObserver(measure);
      ro.current.observe(el);
    }
  }, []);
  return [ref, size];
}

/** The flags under an island's name. */
function Flags({ i, live }: { i: Island; live: { stuck: boolean; rewordings: number } }) {
  if (!i.now && !i.private && live.rewordings < 2 && !live.stuck) return null;
  return (
    <span className="y-flags">
      {i.now && (
        <span className="y-fl now">
          <IconClock className="size-[11px]" />
          now
        </span>
      )}
      {i.private && (
        <span className="y-fl">
          <IconLock className="size-[11px]" />
          private
        </span>
      )}
      {live.rewordings >= 2 && (
        <span className="y-fl wr">
          <IconRefresh className="size-[11px]" />
          {live.rewordings}
        </span>
      )}
      {live.stuck && (
        <span className="y-fl wr">
          <IconAlert className="size-[11px]" />
          stuck
        </span>
      )}
    </span>
  );
}

/** All islands: the dots as one path per colour, the names as buttons. */
function Islands({
  data,
  islands,
  width,
  height,
  phone,
  lit,
  done,
  onOpen,
}: {
  data: MindMapData;
  islands: Island[];
  width: number;
  height: number;
  phone: boolean;
  lit: Set<string> | null;
  done: ReadonlySet<string>;
  onOpen: (id: string) => void;
}) {
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const layout = useMemo(() => {
    if (phone) {
      const k = 6.1;
      const { placed, height: h } = phoneIslands(islands, k, width, 16);
      return { placed, k, s: 1, tx: 0, ty: 0, worldH: h };
    }
    const k = 8.4;
    const saved = readSpots();
    const { placed, spots } = placeIslands(islands, k, saved, Math.max(1, width / height));
    writeSpots(spots);
    const fit = fitIslands(placed, width, height);
    return { placed, k, ...fit, worldH: null };
  }, [islands, width, height, phone]);
  const { placed, s, tx, ty, k } = layout;
  const X = (x: number): number => tx + x * s;
  const Y = (y: number): number => ty + y * s;
  const fade = (id: string): boolean => lit !== null && !lit.has(id);
  const byIsland = new Map(placed.map((p) => [p.id, p]));
  const dots = placed.flatMap((p) =>
    dotsOf(p.nodeIds, byId, k * s, p.role).map((d) => ({
      ...d,
      cx: X(p.x),
      cy: Y(p.y),
      faded: fade(p.id),
    })),
  );
  const arcs =
    phone || lit !== null
      ? []
      : placed.flatMap((q) =>
          q.from.flatMap((f) => {
            const p = byIsland.get(f);
            if (p === undefined) return [];
            const sp = (i: PlacedIsland): PlacedIsland => ({
              ...i,
              x: X(i.x),
              y: Y(i.y),
              r: i.r * s,
            });
            return [{ id: `${f}>${q.id}`, d: arcPath(sp(p), sp(q)) }];
          }),
        );
  return (
    <div
      className="y-world"
      style={{ height: layout.worldH !== null ? `${String(layout.worldH)}px` : '100%' }}
    >
      <svg aria-hidden="true" style={{ '--s': String(Math.max(0.55, s)) } as CSSProperties}>
        {placed.map((p) => (
          <circle
            key={p.id}
            className={`y-blob ${p.role === 'loose' ? 'lo' : p.now ? 'nw' : ''} ${fade(p.id) ? 'fd' : ''}`}
            cx={X(p.x)}
            cy={Y(p.y)}
            r={p.r * s}
          />
        ))}
        {arcs.map((a) => (
          <path key={a.id} className="y-arc" d={a.d} />
        ))}
        {dotPaths(dots).map((p) => (
          <path key={p.cls} className={p.cls.replace(/^dt /, 'y-dt ')} d={p.d} />
        ))}
      </svg>
      {placed.map((p) => {
        const live = liveFlags(p, data, done);
        const aria = [
          p.label,
          p.now ? 'now' : '',
          live.rewordings >= 2 ? `asked ${String(live.rewordings)} times` : '',
          live.stuck ? 'something is stuck' : '',
          p.private ? 'private' : '',
        ]
          .filter((x) => x !== '')
          .join(', ');
        return (
          <button
            key={p.id}
            type="button"
            className={`y-isle ${p.role !== 'topic' ? 'lo' : ''} ${p.todayShare < 0.06 ? 'calm' : ''} ${fade(p.id) ? 'fd' : ''}`}
            style={{ left: `${String(X(p.x))}px`, top: `${String(Y(p.y) + p.r * s + 5)}px` }}
            aria-label={aria}
            onClick={() => {
              onOpen(p.id);
            }}
          >
            <span
              className="y-isle-hit"
              style={{ width: `${String(p.r * s * 2)}px`, height: `${String(p.r * s * 2)}px` }}
            />
            <b>{p.label}</b>
            <Flags i={p} live={live} />
          </button>
        );
      })}
    </div>
  );
}

/** The one-letter look of a tree node. */
const tyOf = (n: IslandNode, island: Island): string =>
  island.role === 'you'
    ? 'u'
    : ({ question: 'q', finding: 'f', doing: 'd', promise: 'p', opinion: 'o' } as const)[n.kind];

/** Inside a topic: its tree left to right (top down on a phone), and the ways out. */
function Topic({
  data,
  island,
  islands,
  width,
  height,
  phone,
  selected,
  stuckIds,
  nowId,
  onPick,
  onIsland,
  onOlder,
}: {
  data: MindMapData;
  island: Island;
  islands: Island[];
  width: number;
  height: number;
  phone: boolean;
  selected: string | null;
  stuckIds: ReadonlySet<string>;
  nowId: string | null;
  onPick: (id: string) => void;
  onIsland: (id: string) => void;
  onOlder: (id: string) => void;
}) {
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const { nodes, more } = topicNodes(island, byId, selected);
  const { tree, rows, depth } = topicTree(nodes, data.edges, phone);
  const W = width - (selected !== null && !phone ? DRAWER : 0);
  const exits: { key: string; label: string; go: () => void }[] = [];
  for (const f of island.from) {
    const from = islands.find((i) => i.id === f);
    if (from !== undefined)
      exits.push({
        key: `from:${f}`,
        label: `Came from: ${from.label}`,
        go: () => {
          onIsland(f);
        },
      });
  }
  for (const o of islands)
    if (o.from.includes(island.id))
      exits.push({
        key: `to:${o.id}`,
        label: `Led to: ${o.label}`,
        go: () => {
          onIsland(o.id);
        },
      });
  if (more > 0)
    exits.push({
      key: 'older',
      label: `${String(more)} older, in Find`,
      go: () => {
        onOlder(island.id);
      },
    });
  const top = phone ? 16 : 110;
  const room = height - 190 - exits.length * 42;
  const gap = phone ? 52 : Math.min(62, room / Math.max(1, rows));
  const off = phone ? 0 : Math.max(0, (room - gap * rows) / 2);
  const cw = phone ? 24 : Math.min(290, (W - 250) / Math.max(1, depth));
  const x0 = phone ? 30 : 56;
  const at = new Map(tree.map((t) => [t.node.id, t]));
  const X = (d: number): number => x0 + d * cw;
  const Y = (r: number): number => top + off + r * gap + 12;
  const worldH = phone ? top + rows * gap + 60 + exits.length * 48 : null;
  return (
    <div className="y-world" style={{ height: worldH !== null ? `${String(worldH)}px` : '100%' }}>
      <svg aria-hidden="true">
        {tree
          .filter((t) => t.parent !== null)
          .map((t) => {
            const p = t.parent !== null ? at.get(t.parent) : undefined;
            if (p === undefined) return null;
            const a = X(p.depth);
            const b = Y(p.row);
            const x = X(t.depth);
            const y = Y(t.row);
            const on = t.node.id === selected || p.node.id === selected;
            const d = phone
              ? `M${String(a)} ${String(b + 15)}V${String(y)}H${String(x - 15)}`
              : `M${String(a + 15)} ${String(b)}C${String(x - 60)} ${String(b)} ${String(a + 60)} ${String(y)} ${String(x - 15)} ${String(y)}`;
            return <path key={t.node.id} className={`y-tree-e ${on ? 'on' : ''}`} d={d} />;
          })}
      </svg>
      {tree.map((t) => {
        const n = t.node;
        const flag = treeFlag(n, stuckIds, nowId);
        const cls = [
          'y-tn',
          !n.open && !n.today ? 'old' : '',
          n.today ? 'hot' : '',
          n.id === nowId ? 'now' : '',
          flag === 'stuck' ? 'stk' : '',
          n.id === selected ? 'sel' : '',
        ].join(' ');
        const x = X(t.depth);
        return (
          <button
            key={n.id}
            type="button"
            className={cls}
            data-ty={tyOf(n, island)}
            style={{
              left: `${String(x - 15)}px`,
              top: `${String(Y(t.row) - 15)}px`,
              maxWidth: `${String(phone ? width - x - 6 : Math.max(150, cw - 14))}px`,
            }}
            aria-current={n.id === selected ? 'true' : undefined}
            onClick={() => {
              onPick(n.id);
            }}
          >
            <span className="y-tn-o">
              <KindIcon kind={MAP_KIND[n.kind]} className="size-[15px]" />
              {n.loop !== null && n.loop !== undefined && n.loop.count >= 2 && (
                <span className="y-tn-times">
                  <IconRefresh className="size-[11px]" />
                  {n.loop.count}
                </span>
              )}
            </span>
            <span className="y-tn-l">
              {n.label}
              {n.private === true && <IconLock className="ml-1 inline size-3" />}
              {flag !== '' && <i>{flag}</i>}
            </span>
          </button>
        );
      })}
      {exits.map((x, i) => (
        <button
          key={x.key}
          type="button"
          className="y-exit"
          style={
            phone
              ? { left: '14px', top: `${String(top + rows * gap + 6 + i * 48)}px` }
              : { left: '40px', bottom: `${String(24 + (exits.length - 1 - i) * 42)}px` }
          }
          onClick={x.go}
        >
          <span className="truncate">{x.label}</span>
          <IconArrowRight className="size-[13px] flex-none" />
        </button>
      ))}
    </div>
  );
}

/** One stuck item with its two moves, done in place. */
function StuckRow({
  item,
  node,
  finished,
  onPick,
  onDone,
}: {
  item: MindMapData['stuck'][number];
  node: IslandNode | undefined;
  /** Done on this page already (the core's list catches up on its next read). */
  finished: boolean;
  onPick: () => void;
  onDone: (id: string) => void;
}) {
  const auth = useAuth();
  const qc = useQueryClient();
  const req = useMonitorRequest();
  const [bulk, setBulk] = useState<'sending' | 'failed' | null>(null);
  const [word, setWord] = useState<string | null>(null);
  const moves = stuckMoves(item);
  useEffect(() => {
    if (req.phase === 'done') onDone(item.nodeId);
  }, [req.phase, item.nodeId, onDone]);
  const go = async (m: StuckMove): Promise<void> => {
    setWord(m.done);
    if (!m.loop) {
      req.send(MONITOR_PATHS.transition, transitionBody(item.nodeId, m.to, node?.status ?? 'open'));
      return;
    }
    setBulk('sending');
    try {
      const d = await getJson(
        `/api/v1/mind/nodes/${encodeURIComponent(item.nodeId)}`,
        mindNodeDetailSchema,
        {},
      );
      const members = (d.loop?.members ?? [d.node]).filter((x) => !isClosed(x.status));
      for (const x of members)
        await postJson(
          MONITOR_PATHS.transition,
          transitionBody(x.id, m.to, x.status, 'The same question again'),
          createdSchema,
          auth.csrfToken,
        );
      setBulk(null);
      onDone(item.nodeId);
      void qc.invalidateQueries({ queryKey: mind2Keys.all });
    } catch {
      setBulk('failed');
    }
  };
  const refused = req.phase === 'refused' || bulk === 'failed';
  const sending = bulk === 'sending' || req.phase === 'sending' || req.phase === 'waiting';
  return (
    <li>
      <button type="button" className="y-li stk" onClick={onPick}>
        <KindIcon kind={item.kind === 'loop' ? 'questions' : 'promises'} className="size-4" />
        <span>
          <b>{item.label}</b>
          {item.reason !== null && item.reason !== '' && <i>{item.reason}</i>}
        </span>
      </button>
      <div className="y-acts">
        {finished ? (
          <span className="y-m" role="status">
            {word ?? 'Done'}
          </span>
        ) : sending ? (
          <span className="y-m" role="status">
            Sending…
          </span>
        ) : (
          <>
            {refused && (
              <span className="y-m text-bad-fg" role="status">
                Didn’t work.
              </span>
            )}
            {moves.map((m, i) => (
              <button
                key={m.label}
                type="button"
                className="y-btn"
                data-variant={i === 0 ? undefined : 'ghost'}
                onClick={() => {
                  void go(m);
                }}
              >
                {refused && i === 0 ? 'Try again' : m.label}
              </button>
            ))}
          </>
        )}
      </div>
    </li>
  );
}

/** Found out or Stuck, in the drawer's place. */
function ListPanel({
  list,
  data,
  now,
  done,
  onPick,
  onDone,
  onClose,
}: {
  list: 'found' | 'stuck';
  data: MindMapData;
  now: number;
  done: ReadonlySet<string>;
  onPick: (id: string) => void;
  onDone: (id: string) => void;
  onClose: () => void;
}) {
  const [full, setFull] = useState(false);
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const title = list === 'found' ? 'Found out' : 'Stuck';
  let body: ReactNode;
  if (list === 'found') {
    const groups = foundOutByDay(data.foundOut, now);
    body =
      groups.length === 0 ? (
        <p className="y-m">Nothing new.</p>
      ) : (
        groups.map((g) => (
          <section key={g.day}>
            <h3 className="y-colh">{g.day}</h3>
            <ul className="y-sl3">
              {g.items.map((f) => {
                const from = f.fromNodeId !== null ? byId.get(f.fromNodeId)?.label : undefined;
                return (
                  <li key={f.nodeId}>
                    <button
                      type="button"
                      className="y-li"
                      onClick={() => {
                        onPick(f.nodeId);
                      }}
                    >
                      <IconSparkle className="size-4 text-ok" />
                      <span>
                        <b>{f.label}</b>
                        {f.said !== null && f.said !== '' && (
                          <span className="y-wsay">{f.said}</span>
                        )}
                        {from !== undefined && <i>{from}</i>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      );
  } else {
    body =
      data.stuck.length === 0 ? (
        <p className="y-m">Nothing. You’re done.</p>
      ) : (
        <ul className="y-sl3">
          {data.stuck.map((s) => (
            <StuckRow
              key={s.nodeId}
              item={s}
              node={byId.get(s.nodeId)}
              finished={done.has(s.nodeId)}
              onPick={() => {
                onPick(s.nodeId);
              }}
              onDone={onDone}
            />
          ))}
        </ul>
      );
  }
  return (
    <aside className="y-mnode" data-full={full ? 'true' : undefined} aria-label={title}>
      <button
        type="button"
        className="y-mnode-grab"
        aria-label={full ? 'Show less' : 'Show all'}
        onClick={() => {
          setFull(!full);
        }}
      />
      <header className="y-mnode-head items-center">
        <h2 className="y-mnode-title mt-0">{title}</h2>
        <button type="button" className="y-icon-btn" aria-label="Close" onClick={onClose}>
          <IconClose className="size-4" />
        </button>
      </header>
      <div className="y-mnode-body gap-5">{body}</div>
    </aside>
  );
}

/** The islands page, given the map. */
function IslandsPage({ data }: { data: MindMapData }) {
  const [params, setParams] = useSearchParams();
  const now = useNow(60_000);
  const [ref, size] = useSize();
  const phone = size.w < PHONE;
  const [done, setDone] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [finding, setFinding] = useState(false);
  const selected = params.get(NODE_PARAM);
  const topic = params.get('topic');
  const listParam = params.get('list');
  const list = listParam === 'found' || listParam === 'stuck' ? listParam : null;
  const findIsland =
    params.get('find')?.startsWith('island:') === true ? (params.get('find') ?? '').slice(7) : null;

  const set = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === '') next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const islands = useMemo(() => islandsOf(data), [data]);
  const islandOf = useMemo(() => islandOfNode(data), [data]);
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const stuckIds = useMemo(
    () => new Set(data.stuck.filter((s) => !done.has(s.nodeId)).map((s) => s.nodeId)),
    [data, done],
  );
  const nstuck = openStuck(data, done);

  // A link to a node opens its island with it selected.
  useEffect(() => {
    if (selected === null || topic !== null || list !== null) return;
    const at = islandOf.get(selected);
    if (at !== undefined && islands.some((i) => i.id === at)) set({ topic: at });
  }, [selected, topic, list, islandOf, islands, set]);

  // Find reaches every node: the whole graph is read once Find or a drawer needs it.
  const needGraph = selected !== null || query.trim() !== '';
  const graph = useQuery({
    queryKey: mindKeys.graph,
    queryFn: ({ signal }) => getJson('/api/v1/mind/graph', mindGraphSchema, {}, signal),
    enabled: needGraph,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
  const stimuli = useQuery({
    queryKey: mind2Keys.stimuli,
    queryFn: ({ signal }) => getJson('/api/v1/mind/stimuli', mindStimuliSchema, {}, signal),
    enabled: selected !== null,
    retry: false,
  });
  const status = useStatus();
  const people = usePeopleList();
  const ownerId = people.data?.items.find((p) => p.isOwner)?.id ?? null;
  const workingOn =
    data.nowNodeId ?? workingOnOf(stimuli.data?.running, status.data?.now?.research);
  const gnodes = useMemo(
    () => new Map((graph.data?.nodes ?? []).map((n) => [n.id, n])),
    [graph.data],
  );
  const personName = useCallback(
    (id: string) =>
      id === ownerId ? 'You' : (graph.data?.people.find((p) => p.id === id)?.name ?? null),
    [graph.data, ownerId],
  );

  const hits = useMemo(() => {
    if (findIsland !== null) {
      const isl = islands.find((i) => i.id === findIsland);
      if (isl === undefined) return [];
      const shown = new Set(topicNodes(isl, byId).nodes.map((n) => n.id));
      return isl.nodeIds
        .flatMap((id) => {
          const n = byId.get(id);
          return n !== undefined && !shown.has(id) ? [n] : [];
        })
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 60)
        .map((n) => ({ id: n.id, kind: MAP_KIND[n.kind], title: n.label, when: '' }));
    }
    if (graph.data === undefined || query.trim() === '') return [];
    return findInMind(graph.data, query, { now, workingOn, ownerId, limit: 8 });
  }, [findIsland, islands, byId, graph.data, query, now, workingOn, ownerId]);

  const pick = useCallback(
    (id: string) => {
      set({ [NODE_PARAM]: id, topic: islandOf.get(id) ?? null, list: null, find: null, q: null });
      setFinding(false);
      setQuery('');
    },
    [set, islandOf],
  );
  const onDone = useCallback((id: string) => {
    setDone((d) => (d.has(id) ? d : new Set(d).add(id)));
  }, []);

  const current = topic !== null ? islands.find((i) => i.id === topic) : undefined;
  const lit = list !== null && current === undefined ? litIslands(data, list, done, now) : null;
  const drawerOpen = selected !== null || list !== null;
  const mapW = size.w - (drawerOpen && !phone ? DRAWER : 0);

  return (
    <div
      className="y-mind"
      data-open={selected !== null ? 'true' : undefined}
      data-list={list !== null ? 'true' : undefined}
    >
      <h1 className="sr-only">Mind</h1>
      <div className="y-gbar">
        <div className="y-find">
          <IconSearch className="size-4" />
          <input
            type="search"
            className="y-control"
            placeholder="Find"
            aria-label="Find in her mind"
            value={query}
            onFocus={() => {
              setFinding(true);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setFinding(true);
              set({ find: null });
            }}
          />
          {findIsland !== null && (
            <button
              type="button"
              className="y-find-kind"
              aria-label="Stop showing older ones"
              onClick={() => {
                set({ find: null });
              }}
            >
              Older ×
            </button>
          )}
          {(findIsland !== null || (finding && query.trim() !== '')) && (
            <ul className="y-hits" aria-label="Found">
              {hits.length === 0 ? (
                <li>
                  <p className="px-3.5 py-3 text-[13.5px] text-muted">
                    {graph.isPending && findIsland === null ? 'Looking…' : 'Nothing found'}
                  </p>
                </li>
              ) : (
                hits.map((h) => (
                  <li key={h.id}>
                    <button
                      type="button"
                      data-kind={h.kind}
                      onClick={() => {
                        pick(h.id);
                      }}
                    >
                      <KindIcon kind={h.kind} className="size-4" />
                      <span className="min-w-0 flex-1 truncate">{h.title}</span>
                      {h.when !== '' && <span className="y-d">{h.when}</span>}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        {current === undefined ? (
          <div className="y-seg" role="group" aria-label="Show">
            <button
              type="button"
              aria-pressed={list === 'found'}
              onClick={() => {
                set({ list: list === 'found' ? null : 'found', [NODE_PARAM]: null });
              }}
            >
              <IconSparkle className="size-4" />
              Found out
            </button>
            <button
              type="button"
              aria-pressed={list === 'stuck'}
              onClick={() => {
                set({ list: list === 'stuck' ? null : 'stuck', [NODE_PARAM]: null });
              }}
            >
              <IconAlert className="size-4" />
              Stuck
              {nstuck > 0 && <span className="y-num2">{nstuck}</span>}
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="y-btn"
              onClick={() => {
                set({ topic: null, [NODE_PARAM]: null });
              }}
            >
              <IconArrowRight className="size-4 rotate-180" />
              All topics
            </button>
            <h2 className="y-tname">{current.label}</h2>
          </>
        )}
      </div>
      <div ref={ref} className="y-isl pt-[70px] max-md:pt-[120px]">
        {current === undefined ? (
          islands.length === 0 ? (
            <p className="y-mind-note">Nothing on her mind yet.</p>
          ) : (
            <Islands
              data={data}
              islands={islands}
              width={mapW}
              height={Math.max(420, size.h - 70)}
              phone={phone}
              lit={lit}
              done={done}
              onOpen={(id) => {
                set({ topic: id, list: null, [NODE_PARAM]: null });
              }}
            />
          )
        ) : (
          <Topic
            data={data}
            island={current}
            islands={islands}
            width={size.w}
            height={Math.max(420, size.h)}
            phone={phone}
            selected={selected}
            stuckIds={stuckIds}
            nowId={workingOn}
            onPick={(id) => {
              set({ [NODE_PARAM]: id });
            }}
            onIsland={(id) => {
              set({ topic: id, [NODE_PARAM]: null });
            }}
            onOlder={(id) => {
              set({ find: `island:${id}` });
            }}
          />
        )}
      </div>
      {selected !== null ? (
        <MindNodePanel
          key={selected}
          id={selected}
          nodes={gnodes}
          workingOn={workingOn}
          personName={personName}
          onOpen={pick}
          onClose={() => {
            set({ [NODE_PARAM]: null });
          }}
        />
      ) : list !== null ? (
        <ListPanel
          list={list}
          data={data}
          now={now}
          done={done}
          onPick={pick}
          onDone={onDone}
          onClose={() => {
            set({ list: null });
          }}
        />
      ) : null}
    </div>
  );
}

/** Mind: the islands when the core has them, the earlier map otherwise. */
export function MindPage() {
  const map = useQuery({
    queryKey: mindMapKey,
    queryFn: ({ signal }) => getJson('/api/v1/mind/map', mindMapSchema, {}, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  if (map.isError && isMindUnsupported(map.error)) return <MindMapPage />;
  if (map.isError)
    return (
      <div className="y-mind">
        <p className="y-mind-note">Her mind did not load.</p>
      </div>
    );
  if (map.data === undefined)
    return (
      <div className="y-mind">
        <p className="y-mind-note">Loading…</p>
      </div>
    );
  return <IslandsPage data={map.data} />;
}

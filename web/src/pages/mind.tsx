import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  MindGraph,
  PULSE_MS,
  type FloatingThought,
  type Highlights,
} from '../components/mind-graph';
import {
  MindEmptyExplanation,
  MindLegend,
  MindNodeDetailView,
  MindNodeTable,
  MindUnsupported,
  ThoughtList,
} from '../components/mind-view';
import { ErrorState, PageHeader, Spinner } from '../components/ui';
import { errorMessage, getJson } from '../lib/api';
import { browserClock } from '../lib/clock';
import { formatDateTime, formatInt } from '../lib/format';
import {
  compartmentOptions,
  compartmentValue,
  createMindStore,
  createReplay,
  EVENTS_PAGE,
  isMindUnsupported,
  loadEventLog,
  mergeThoughts,
  mindEventsPageSchema,
  mindGraphSchema,
  mindKeys,
  mindNodeDetailSchema,
  NO_FILTERS,
  REPLAY_EVENT_CAP,
  sortNodes,
  thoughtsPageSchema,
  viewOf,
  type MindEvent,
  type MindFilters,
  type MindGraph as MindGraphData,
  type NodeSortKey,
  type Replay,
  type Thought,
  type TouchedWithin,
} from '../lib/mind';
import { useMindStream, type MindStreamStatus } from '../lib/mind-stream';
import { usePersonaName } from '../lib/persona-name';

const clock = browserClock;
/** How long a thought floats near its node. */
const FLOAT_MS = 10_000;
/** Replay speeds, in events per second. */
const SPEEDS = [2, 8, 32, 128] as const;
const EMPTY_HIGHLIGHTS: Highlights = { nodes: new Map(), edges: new Map() };

const TOUCHED: { value: TouchedWithin; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: '24h', label: 'Touched in 24 h' },
  { value: '7d', label: 'Touched in 7 days' },
  { value: '30d', label: 'Touched in 30 days' },
];

/** The replay's state on the page. */
interface ReplayState {
  replay: Replay;
  capped: boolean;
  index: number;
  playing: boolean;
  speed: (typeof SPEEDS)[number];
}

function StreamDot({ status }: { status: MindStreamStatus }) {
  const label =
    status === 'live'
      ? 'live'
      : status === 'reconnecting'
        ? 'reconnecting…'
        : status === 'stopped'
          ? 'not live'
          : 'connecting…';
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
      <span className="relative flex size-2">
        {status === 'live' && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
        )}
        <span
          className={`relative inline-flex size-2 rounded-full ${
            status === 'live'
              ? 'bg-emerald-400'
              : status === 'stopped'
                ? 'bg-zinc-600'
                : 'bg-amber-400'
          }`}
        />
      </span>
      {label}
    </span>
  );
}

/**
 * Mind: her curiosities, opinions, projects, habits, sparks and notes as a living graph, updated
 * live from the core's mind stream, with her stream of consciousness beside it, a replay of the
 * whole event log, a details panel per node and a plain list for debugging.
 */
export function MindPage() {
  const name = usePersonaName();
  const qc = useQueryClient();
  const graphQuery = useQuery({
    queryKey: mindKeys.graph,
    queryFn: ({ signal }) => getJson('/api/v1/mind/graph', mindGraphSchema, {}, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  const unsupported = graphQuery.isError && isMindUnsupported(graphQuery.error);

  // The live model: built from the fetched graph, then changed in place by live events.
  const [store] = useState(createMindStore);
  const snap = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const [loaded, setLoaded] = useState<MindGraphData | null>(null);
  if (graphQuery.data !== undefined && graphQuery.data !== loaded) {
    // A new graph (first load or a refetch): start over from it.
    setLoaded(graphQuery.data);
    store.load(graphQuery.data);
  }
  const streamFrom = loaded?.lastEventId ?? null;

  const [tab, setTab] = useState<'graph' | 'list'>('graph');
  const [filters, setFilters] = useState<MindFilters>(NO_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showThoughts, setShowThoughts] = useState(true);
  const [sort, setSort] = useState<{ key: NodeSortKey; dir: 'asc' | 'desc' }>({
    key: 'lastTouchedAt',
    dir: 'desc',
  });
  const [highlights, setHighlights] = useState<Highlights>(EMPTY_HIGHLIGHTS);
  const [floating, setFloating] = useState<FloatingThought[]>([]);
  const [liveThoughts, setLiveThoughts] = useState<Thought[]>([]);
  const [olderThoughts, setOlderThoughts] = useState<Thought[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(undefined);
  const [replay, setReplay] = useState<ReplayState | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [tick, setTick] = useState(() => clock.now());

  // Recency is measured against a clock that moves once a minute (enough for a fade over days).
  useEffect(() => {
    let cancel = (): void => undefined;
    const loop = (): void => {
      setTick(clock.now());
      cancel = clock.setTimer(loop, 60_000);
    };
    cancel = clock.setTimer(loop, 60_000);
    return () => {
      cancel();
    };
  }, []);

  const glow = useCallback((nodes: string[], edges: string[]) => {
    if (nodes.length === 0 && edges.length === 0) return;
    const t = clock.now();
    setHighlights((prev) => {
      const n = new Map([...prev.nodes].filter(([, s]) => t - s < PULSE_MS));
      const e = new Map([...prev.edges].filter(([, s]) => t - s < PULSE_MS));
      for (const id of nodes) n.set(id, t);
      for (const k of edges) e.set(k, t);
      return { nodes: n, edges: e };
    });
  }, []);

  const float = useCallback((key: string, nodeId: string, text: string) => {
    setFloating((prev) => [...prev.filter((f) => f.key !== key), { key, nodeId, text }].slice(-4));
    clock.setTimer(() => {
      setFloating((prev) => prev.filter((f) => f.key !== key));
    }, FLOAT_MS);
  }, []);

  const replaying = replay !== null;
  const replayingRef = useRef(replaying);
  useEffect(() => {
    replayingRef.current = replaying;
  }, [replaying]);
  const selectedRef = useRef(selectedId);
  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  /** Fetches nodes a live event mentioned but the page does not know fully yet. */
  const fetchMissing = useCallback(
    (ids: string[]) => {
      for (const id of ids) {
        void getJson(`/api/v1/mind/nodes/${encodeURIComponent(id)}`, mindNodeDetailSchema)
          .then((detail) => {
            const pid = detail.node.personId;
            const unknownPerson = pid !== null && store.snapshot().model?.people.has(pid) === false;
            store.merge(detail);
            if (unknownPerson) {
              // A new person: the graph names them (only their names are taken from it).
              void getJson('/api/v1/mind/graph', mindGraphSchema).then((g) => {
                store.name(g.people);
              });
            }
          })
          .catch(() => undefined);
      }
    },
    [store],
  );

  const onEvent = useCallback(
    (e: MindEvent) => {
      const change = store.apply(e);
      if (change.missing.length > 0) fetchMissing(change.missing);
      if (change.thought !== null) {
        const thought = change.thought;
        setLiveThoughts((prev) => mergeThoughts([thought], prev, 200));
      }
      if (e.nodeId !== null && e.nodeId === selectedRef.current)
        void qc.invalidateQueries({ queryKey: mindKeys.node(e.nodeId) });
      if (replayingRef.current) return;
      glow(
        [change.touched, change.addedNode].filter((x): x is string => x !== null),
        change.addedEdge !== null ? [change.addedEdge] : [],
      );
      if (change.thought !== null) {
        const anchor = change.thought.nodeIds.find(
          (id) => store.snapshot().model?.nodes.has(id) === true,
        );
        if (anchor !== undefined) float(change.thought.id, anchor, change.thought.text);
      }
    },
    [store, fetchMissing, glow, float, qc],
  );

  const stream = useMindStream(unsupported ? null : streamFrom, onEvent, clock);

  // Thoughts: the newest page, then older pages on demand, plus the live ones.
  const thoughtsQuery = useQuery({
    queryKey: mindKeys.thoughts,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/thoughts', thoughtsPageSchema, { limit: 50 }, signal),
    enabled: graphQuery.isSuccess,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  const nextBefore =
    olderCursor === undefined ? (thoughtsQuery.data?.nextBefore ?? null) : olderCursor;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadOlder = (): void => {
    if (nextBefore === null) return;
    setLoadingOlder(true);
    void getJson('/api/v1/mind/thoughts', thoughtsPageSchema, { before: nextBefore, limit: 50 })
      .then((page) => {
        setOlderThoughts((prev) => mergeThoughts(prev, page.items, 2000));
        setOlderCursor(page.nextBefore);
      })
      .catch(() => undefined)
      .finally(() => {
        setLoadingOlder(false);
      });
  };
  const thoughts = useMemo(
    () =>
      mergeThoughts(liveThoughts, [...(thoughtsQuery.data?.items ?? []), ...olderThoughts], 2500),
    [liveThoughts, thoughtsQuery.data, olderThoughts],
  );

  // Replay: load the whole event log, then step through it.
  const startReplay = (): void => {
    const model = store.snapshot().model;
    if (model === null) return;
    setReplayLoading(true);
    setReplayError(null);
    void loadEventLog((after) =>
      getJson('/api/v1/mind/events', mindEventsPageSchema, { after, limit: EVENTS_PAGE }),
    )
      .then(({ events, capped }) => {
        const current = {
          nodes: [...model.nodes.values()],
          edges: [...model.edges.values()],
          people: [...model.people].map(([id, n]) => ({ id, name: n })),
        };
        const r = createReplay(current, events);
        r.seek(0);
        setHighlights(EMPTY_HIGHLIGHTS);
        setFloating([]);
        setReplay({ replay: r, capped, index: 0, playing: events.length > 0, speed: SPEEDS[1] });
      })
      .catch((e: unknown) => {
        setReplayError(errorMessage(e));
      })
      .finally(() => {
        setReplayLoading(false);
      });
  };
  const seekTo = useCallback(
    (index: number, animate: boolean) => {
      if (replay === null) return;
      const r = replay.replay;
      r.seek(index);
      if (animate) {
        const step = r.lastStep;
        glow(
          [...new Set([...step.addedNodes, ...step.touched])].slice(-20),
          step.addedEdges.slice(-20),
        );
      }
      setReplay({ ...replay, index: r.index, playing: replay.playing && r.index < r.length });
    },
    [replay, glow],
  );
  const playing = replay?.playing ?? false;
  const speed = replay?.speed ?? SPEEDS[0];
  const replayIndex = replay?.index ?? 0;
  useEffect(() => {
    if (!playing) return;
    // At most ten steps a second; faster speeds move several events per step.
    const per = Math.max(1, Math.round(speed / 10));
    const ms = speed >= 10 ? 100 : Math.round(1000 / speed);
    const cancel = clock.setTimer(() => {
      seekTo(replayIndex + per, true);
    }, ms);
    return cancel;
  }, [playing, speed, replayIndex, seekTo]);

  // What is shown: the live model, or the replay's model at its index.
  const model = snap.model;
  const shownModel = replay !== null ? replay.replay.model : model;
  const replayAt = replay?.replay.at ?? null;
  // During a replay, recency is measured against the replay's time, so its fresh nodes glow.
  const now = replay !== null && replayAt !== null ? Date.parse(replayAt) : tick;
  // The models are changed in place: the snapshot and the replay state are new objects per change.
  const view = useMemo(() => {
    const m = replay !== null ? replay.replay.model : snap.model;
    return m === null ? null : viewOf(m, filters, now);
  }, [snap, replay, filters, now]);
  const people = shownModel?.people ?? new Map<string, string>();
  const titles = useMemo(() => {
    const m = new Map<string, string>();
    if (snap.model !== null)
      for (const n of snap.model.nodes.values())
        m.set(n.id, n.title === '' ? '(untitled)' : n.title);
    return m;
  }, [snap]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    const shown = replay !== null ? replay.replay.model : snap.model;
    if (shown !== null)
      for (const n of shown.nodes.values()) m.set(n.type, (m.get(n.type) ?? 0) + 1);
    return m;
  }, [snap, replay]);
  const compartments = useMemo(
    () =>
      snap.model === null ? [] : compartmentOptions(snap.model.nodes.values(), snap.model.people),
    [snap],
  );
  const shownThoughts = useMemo(
    () =>
      filters.compartment.kind === 'all'
        ? thoughts
        : thoughts.filter((t) => {
            const c = filters.compartment;
            return c.kind === 'public'
              ? t.visibility.kind === 'public'
              : c.kind === 'person' &&
                  t.visibility.kind === 'private' &&
                  t.visibility.audience.includes(c.id);
          }),
    [thoughts, filters.compartment],
  );

  const detailQuery = useQuery({
    queryKey: mindKeys.node(selectedId ?? ''),
    queryFn: ({ signal }) =>
      getJson(
        `/api/v1/mind/nodes/${encodeURIComponent(selectedId ?? '')}`,
        mindNodeDetailSchema,
        {},
        signal,
      ),
    enabled: selectedId !== null,
    retry: 1,
  });

  const toggleType = (t: string): void => {
    setFilters((f) => ({
      ...f,
      types: f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t],
    }));
  };

  const header = (
    <PageHeader
      title="Mind"
      description={`What ${name} wonders about, believes, works on and keeps doing, as it grows.`}
    />
  );

  if (graphQuery.isPending)
    return (
      <>
        {header}
        <Spinner />
      </>
    );
  if (unsupported)
    return (
      <>
        {header}
        <MindUnsupported />
      </>
    );
  if (graphQuery.isError || view === null || model === null)
    return (
      <>
        {header}
        <ErrorState error={graphQuery.error} onRetry={() => void graphQuery.refetch()} />
      </>
    );

  const total = model.nodes.size;
  const listNodes = sortNodes(view.nodes, sort.key, sort.dir);

  return (
    <>
      {header}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-700"
            role="tablist"
          >
            {(['graph', 'list'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => {
                  setTab(t);
                }}
                className={`rounded-md px-3 py-1 text-sm font-medium ${
                  tab === t
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {t === 'graph' ? 'Graph' : 'List'}
              </button>
            ))}
          </div>
          <select
            aria-label="Compartment"
            value={compartmentValue(filters.compartment)}
            onChange={(e) => {
              const c = compartments.find((o) => o.value === e.target.value);
              if (c !== undefined) setFilters((f) => ({ ...f, compartment: c.compartment }));
            }}
          >
            {compartments.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Last touched"
            value={filters.touchedWithin}
            onChange={(e) => {
              const v = TOUCHED.find((o) => o.value === e.target.value);
              if (v !== undefined) setFilters((f) => ({ ...f, touchedWithin: v.value }));
            }}
          >
            {TOUCHED.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            type="search"
            placeholder="Search titles"
            aria-label="Search titles"
            value={filters.search}
            onChange={(e) => {
              setFilters((f) => ({ ...f, search: e.target.value }));
            }}
            className="w-48"
          />
          <span className="ml-auto text-xs text-zinc-500 tabular-nums">
            {formatInt(view.nodes.length)} of{' '}
            {formatInt(replay !== null ? (shownModel?.nodes.size ?? 0) : total)} nodes
          </span>
        </div>

        {tab === 'list' ? (
          <div className="card">
            <MindNodeTable
              nodes={listNodes}
              people={people}
              sort={sort}
              onSort={(key) => {
                setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));
              }}
              onSelect={(id) => {
                setSelectedId(id);
                setTab('graph');
              }}
            />
          </div>
        ) : (
          <div className="mind-stage dark relative h-[calc(100vh-13rem)] min-h-[520px] overflow-hidden rounded-xl border border-zinc-800 text-zinc-100">
            <MindGraph
              view={view}
              now={now}
              selectedId={selectedId}
              highlights={highlights}
              floating={replay !== null ? [] : floating}
              onSelect={setSelectedId}
              clock={clock}
            />

            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2">
              <div className="pointer-events-auto rounded-lg bg-zinc-950/70 p-1.5 backdrop-blur">
                <MindLegend selected={filters.types} counts={counts} onToggle={toggleType} />
              </div>
              <div className="pointer-events-auto ml-auto flex items-center gap-2 rounded-lg bg-zinc-950/70 px-2.5 py-1.5 backdrop-blur">
                {replay === null ? (
                  <StreamDot status={stream.status} />
                ) : (
                  <span className="text-xs text-violet-300">replay</span>
                )}
                <button
                  type="button"
                  className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-200 hover:bg-zinc-800"
                  onClick={() => {
                    setShowThoughts((s) => !s);
                  }}
                  aria-expanded={showThoughts}
                >
                  {showThoughts ? 'Hide thoughts' : 'Thoughts'}
                </button>
              </div>
            </div>

            {total === 0 && replay === null && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <MindEmptyExplanation name={name} />
              </div>
            )}

            {(showThoughts || selectedId !== null) && (
              <aside className="absolute top-16 right-3 bottom-20 flex w-80 max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/85 shadow-2xl backdrop-blur">
                {selectedId !== null ? (
                  <>
                    <header className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
                      <h2 className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
                        Node
                      </h2>
                      <button
                        type="button"
                        className="rounded px-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                        aria-label="Close the node details"
                        onClick={() => {
                          setSelectedId(null);
                        }}
                      >
                        ×
                      </button>
                    </header>
                    <div className="flex-1 overflow-y-auto px-3 py-3">
                      {detailQuery.isPending ? (
                        <Spinner />
                      ) : detailQuery.isError ? (
                        <p className="text-sm text-zinc-400">
                          {detailQuery.error instanceof Error &&
                          'status' in detailQuery.error &&
                          detailQuery.error.status === 404
                            ? 'This node is no longer in her mind.'
                            : errorMessage(detailQuery.error)}
                        </p>
                      ) : (
                        <MindNodeDetailView
                          detail={detailQuery.data}
                          people={model.people}
                          titles={titles}
                          now={tick}
                          onSelectNode={setSelectedId}
                        />
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <header className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
                      <h2 className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
                        Stream of consciousness
                      </h2>
                    </header>
                    <div className="flex-1 overflow-y-auto px-3">
                      {thoughtsQuery.isPending ? (
                        <Spinner />
                      ) : thoughtsQuery.isError ? (
                        <p className="py-4 text-sm text-zinc-400">
                          {errorMessage(thoughtsQuery.error)}
                        </p>
                      ) : (
                        <>
                          <ThoughtList
                            thoughts={shownThoughts}
                            people={model.people}
                            titles={titles}
                            onSelectNode={setSelectedId}
                          />
                          {nextBefore !== null && (
                            <div className="py-3 text-center">
                              <button
                                type="button"
                                disabled={loadingOlder}
                                className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                                onClick={loadOlder}
                              >
                                {loadingOlder ? 'Loading…' : 'Older thoughts'}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}
              </aside>
            )}

            <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-2 rounded-lg bg-zinc-950/75 px-3 py-2 text-xs text-zinc-300 backdrop-blur">
              {replay === null ? (
                <>
                  <button
                    type="button"
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-100 hover:bg-zinc-800 disabled:opacity-50"
                    disabled={replayLoading || total === 0}
                    onClick={startReplay}
                  >
                    {replayLoading ? 'Loading the event log…' : 'Replay her history'}
                  </button>
                  <span className="text-zinc-500">
                    Watch nodes appear and links grow, from the first event to now.
                  </span>
                  {replayError !== null && <span className="text-red-300">{replayError}</span>}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="w-16 rounded border border-zinc-700 px-2 py-1 text-zinc-100 hover:bg-zinc-800"
                    onClick={() => {
                      if (replay.index >= replay.replay.length) {
                        replay.replay.seek(0);
                        setReplay({ ...replay, index: 0, playing: true });
                      } else setReplay({ ...replay, playing: !replay.playing });
                    }}
                  >
                    {replay.playing ? 'Pause' : 'Play'}
                  </button>
                  <select
                    aria-label="Replay speed"
                    value={replay.speed}
                    className="py-0.5 text-xs"
                    onChange={(e) => {
                      const v = SPEEDS.find((s) => String(s) === e.target.value);
                      if (v !== undefined) setReplay((r) => (r === null ? r : { ...r, speed: v }));
                    }}
                  >
                    {SPEEDS.map((s) => (
                      <option key={s} value={s}>
                        {s} events/s
                      </option>
                    ))}
                  </select>
                  <input
                    type="range"
                    aria-label="Replay position"
                    min={0}
                    max={replay.replay.length}
                    value={replay.index}
                    onChange={(e) => {
                      seekTo(Number(e.target.value), false);
                    }}
                    className="min-w-40 flex-1 border-none bg-transparent p-0 accent-violet-400 shadow-none"
                  />
                  <span className="tabular-nums text-zinc-400">
                    {formatInt(replay.index)} / {formatInt(replay.replay.length)}
                    {replayAt !== null ? ` · ${formatDateTime(replayAt)}` : ''}
                  </span>
                  {replay.capped && (
                    <span className="text-amber-300">
                      Only the first {formatInt(REPLAY_EVENT_CAP)} events are replayed.
                    </span>
                  )}
                  <button
                    type="button"
                    className="ml-auto rounded border border-zinc-700 px-2.5 py-1 text-zinc-100 hover:bg-zinc-800"
                    onClick={() => {
                      setReplay(null);
                    }}
                  >
                    Back to live
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {stream.error !== null && stream.status !== 'live' && replay === null && (
          <p className="text-xs text-zinc-500">Live updates: {stream.error}</p>
        )}
      </div>
    </>
  );
}

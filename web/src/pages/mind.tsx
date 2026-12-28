import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router';
import {
  IconBubble,
  IconChevron,
  IconFit,
  IconHistory,
  IconPause,
  IconPlay,
  IconSearch,
} from '../components/icons';
import {
  MindGraph,
  PULSE_MS,
  type FloatingThought,
  type Highlights,
} from '../components/mind-graph';
import {
  MindEmptyExplanation,
  MindHabitsList,
  MindLegend,
  MindNodeTable,
  MindUnsupported,
  ThoughtList,
} from '../components/mind-view';
import { Select } from '../components/kit/controls';
import { MindExportButton } from '../components/mind-export-panel';
import { MindPulse } from '../components/mind-pulse';
import { MindNodeDetailWithUndo } from '../components/mind-undo';
import { MindTimelinePanel } from '../components/mind-timeline';
import { ErrorState, Spinner } from '../components/ui';
import { MindHeader } from '../components/monitor-kit';
import { errorMessage, getJson } from '../lib/api';
import { browserClock } from '../lib/clock';
import { formatInt } from '../lib/format';
import {
  compartmentOptions,
  compartmentValue,
  createMindStore,
  createReplay,
  EVENTS_PAGE,
  isMindUnsupported,
  loadEventLog,
  mergeThoughts,
  mindCounter,
  mindEventsPageSchema,
  mindGraphSchema,
  mindKeys,
  mindNodeDetailSchema,
  NO_FILTERS,
  isLiveNode,
  replayTicks,
  REPLAY_EVENT_CAP,
  shortDate,
  shortDateTime,
  sortNodes,
  thoughtsOnDay,
  thoughtsPageSchema,
  viewOf,
  type MindEvent,
  type MindFilters,
  type MindGraph as MindGraphData,
  type MindModel,
  type NodeSortKey,
  type Replay,
  type Thought,
  type TouchedWithin,
} from '../lib/mind';
import { useMindStream, type MindStreamStatus } from '../lib/mind-stream';
import { usePersonaName, useStatus } from '../lib/persona-name';

const clock = browserClock;
/** How long a thought floats near its node. */
const FLOAT_MS = 10_000;
/** Replay speeds, in events per second. */
const SPEEDS = [2, 8, 32, 128] as const;
/** The views of the Mind page. */
type MindTab = 'graph' | 'list' | 'habits' | 'timeline';
const MIND_TABS: readonly { value: MindTab; label: string }[] = [
  { value: 'graph', label: 'Graph' },
  { value: 'list', label: 'List' },
  { value: 'habits', label: 'Habits' },
  { value: 'timeline', label: 'Timeline' },
];
const EMPTY_HIGHLIGHTS: Highlights = { nodes: new Map(), edges: new Map() };
/** Room the replay bar takes at the bottom of the stage. */
const REPLAY_BAR_PX = 96;

const TOUCHED: { value: TouchedWithin; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
];

/** The replay's state on the page. */
interface ReplayState {
  replay: Replay;
  /** Event times, oldest first (for the density ticks). */
  times: number[];
  capped: boolean;
  index: number;
  playing: boolean;
  speed: (typeof SPEEDS)[number];
}

/** A copy of the model's maps, so a paused view stays as it was while events keep coming. */
function freeze(m: MindModel): MindModel {
  return {
    nodes: new Map(m.nodes),
    edges: new Map(m.edges),
    people: new Map(m.people),
    lastEventId: m.lastEventId,
  };
}

/** The pause button with the live state beside it ("LIVE", "PAUSED", "REPLAY"). */
function LivePill({
  status,
  paused,
  replaying,
  onToggle,
}: {
  status: MindStreamStatus;
  paused: boolean;
  replaying: boolean;
  onToggle: () => void;
}) {
  const label = replaying
    ? 'REPLAY'
    : paused
      ? 'PAUSED'
      : status === 'live'
        ? 'LIVE'
        : status === 'reconnecting'
          ? 'RECONNECTING'
          : status === 'stopped'
            ? 'NOT LIVE'
            : 'CONNECTING';
  const dot = replaying
    ? 'bg-[#8b7cf6]'
    : paused
      ? 'bg-[#8a90a6]'
      : status === 'live'
        ? 'bg-emerald-400'
        : status === 'stopped'
          ? 'bg-zinc-600'
          : 'bg-amber-400';
  const text = replaying
    ? 'text-[#b4a9ff]'
    : paused
      ? 'text-[#8a90a6]'
      : status === 'live'
        ? 'text-emerald-400'
        : 'text-[#c4c8d8]';
  return (
    <div className="mind-glass flex h-9 items-center gap-2 pr-3 pl-1">
      <button
        type="button"
        className="inline-flex size-7 items-center justify-center rounded-md text-[#c4c8d8] transition-colors hover:bg-white/10 hover:text-[#e6e8f0] disabled:opacity-40"
        aria-label={paused ? 'Resume live updates' : 'Pause live updates'}
        aria-pressed={paused}
        disabled={replaying}
        onClick={onToggle}
      >
        {paused ? <IconPlay className="size-3.5" /> : <IconPause className="size-4" />}
      </button>
      <span className="relative flex size-2">
        {!replaying && !paused && status === 'live' && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-50 motion-reduce:animate-none" />
        )}
        <span className={`relative inline-flex size-2 rounded-full ${dot}`} />
      </span>
      <span className={`text-[11px] font-semibold tracking-[0.08em] ${text}`}>{label}</span>
    </div>
  );
}

/**
 * Mind: her curiosities, opinions, projects, habits, sparks and notes as a living graph, updated
 * live from the core's mind stream, with her stream of consciousness beside it, a replay of the
 * whole event log, a details panel per node (where the owner can undo one change), a plain list
 * for debugging, her habits by strength, and the timeline of major changes with their why. Her
 * content ideas (posts, threads, videos) are decided on the Content page.
 */
export function MindPage() {
  const name = usePersonaName();
  const status = useStatus();
  const epochStart = status.data?.persona?.epoch?.startedAt ?? null;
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

  const [tab, setTab] = useState<MindTab>('graph');
  const [filters, setFilters] = useState<MindFilters>(NO_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showThoughts, setShowThoughts] = useState(false);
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
  const [paused, setPaused] = useState<MindModel | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [tick, setTick] = useState(() => clock.now());
  const search = useRef<HTMLInputElement>(null);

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

  // "/" jumps to the search box (unless typing somewhere already).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      )
        return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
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
  const pausedRef = useRef(false);
  useEffect(() => {
    pausedRef.current = paused !== null;
  }, [paused]);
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
      // While replaying or paused, the model keeps up but nothing moves on the stage.
      if (replayingRef.current || pausedRef.current) return;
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
        setReplay({
          replay: r,
          times: events.map((e) => Date.parse(e.ts)).map((t) => (Number.isFinite(t) ? t : 0)),
          capped,
          index: 0,
          playing: events.length > 0,
          speed: SPEEDS[2],
        });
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
  const ticks = useMemo(() => replayTicks(replay?.times ?? []), [replay?.times]);

  // What is shown: the replay's model, the paused copy, or the live model.
  const model = snap.model;

  // A deep link (`/mind?node=<id>`, from search or a chip) selects that node once it is in the
  // graph; selecting brings it to the middle as clicking it does.
  const [params] = useSearchParams();
  const linkedNode = params.get('node');
  const [adoptedLink, setAdoptedLink] = useState<string | null>(null);
  if (linkedNode !== null && linkedNode !== adoptedLink && model?.nodes.has(linkedNode) === true) {
    setAdoptedLink(linkedNode);
    setSelectedId(linkedNode);
    setTab('graph');
  }
  const shownModel = replay !== null ? replay.replay.model : (paused ?? model);
  const replayAt = replay?.replay.at ?? null;
  // During a replay, recency is measured against the replay's time, so its fresh nodes glow.
  const now = replay !== null && replayAt !== null ? Date.parse(replayAt) : tick;
  // The models are changed in place: the snapshot and the replay state are new objects per change.
  const view = useMemo(() => {
    const m = replay !== null ? replay.replay.model : (paused ?? snap.model);
    return m === null ? null : viewOf(m, filters, now);
  }, [snap, replay, paused, filters, now]);
  const people = shownModel?.people ?? new Map<string, string>();
  const titles = useMemo(() => {
    const m = new Map<string, string>();
    if (snap.model !== null)
      for (const n of snap.model.nodes.values())
        m.set(n.id, n.title === '' ? '(untitled)' : n.title);
    return m;
  }, [snap]);
  const types = useMemo(() => {
    const m = new Map<string, string>();
    if (snap.model !== null) for (const n of snap.model.nodes.values()) m.set(n.id, n.type);
    return m;
  }, [snap]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    const shown = replay !== null ? replay.replay.model : (paused ?? snap.model);
    if (shown !== null)
      for (const n of shown.nodes.values())
        if (filters.showFinished || isLiveNode(n)) m.set(n.type, (m.get(n.type) ?? 0) + 1);
    return m;
  }, [snap, replay, paused, filters.showFinished]);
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
  const today = thoughtsOnDay(thoughts, tick);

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

  /** Opens a node's details beside the graph (from the list, the timeline or an idea). */
  const openNode = (id: string): void => {
    setSelectedId(id);
    setTab('graph');
  };

  const toggleType = (t: string): void => {
    setFilters((f) => ({
      ...f,
      types: f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t],
    }));
  };

  const header = (
    <MindHeader
      title="Explore"
      sub={`Every node of ${name}'s mind and how it grows: the graph, the list, habits and the timeline`}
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

  const total = replay !== null ? (shownModel?.nodes.size ?? 0) : (shownModel ?? model).nodes.size;
  const listNodes = sortNodes(view.nodes, sort.key, sort.dir);
  const drawerOpen = selectedId !== null && tab === 'graph';
  const showBar = replay !== null || replayLoading || replayError !== null;
  const streamLabel = today === 0 ? 'no thoughts yet' : `${formatInt(today)} today`;

  return (
    <>
      {header}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="y-segmented" role="tablist" aria-label="View">
            {MIND_TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={tab === t.value}
                onClick={() => {
                  setTab(t.value);
                }}
                className="y-segment"
              >
                {t.label}
              </button>
            ))}
          </div>
          {/* The filters shape the graph and the list; the timeline and the ideas are lists of their own. */}
          {(tab === 'graph' || tab === 'list') && (
            <>
              <Select
                label="Compartment"
                value={compartmentValue(filters.compartment)}
                options={compartments}
                onChange={(v) => {
                  const c = compartments.find((o) => o.value === v);
                  if (c !== undefined) setFilters((f) => ({ ...f, compartment: c.compartment }));
                }}
              />
              <Select<TouchedWithin>
                label="Last touched"
                value={filters.touchedWithin}
                options={TOUCHED}
                onChange={(v) => {
                  setFilters((f) => ({ ...f, touchedWithin: v }));
                }}
              />
              <label className="relative flex items-center">
                <IconSearch className="pointer-events-none absolute left-2.5 size-4 text-muted" />
                <input
                  ref={search}
                  type="search"
                  placeholder="Search her mind…"
                  aria-label="Search titles"
                  value={filters.search}
                  onChange={(e) => {
                    setFilters((f) => ({ ...f, search: e.target.value }));
                  }}
                  className="y-control y-search w-60"
                />
                <kbd className="y-kbd absolute right-2">/</kbd>
              </label>
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={filters.showFinished}
                  onChange={(e) => {
                    setFilters((f) => ({ ...f, showFinished: e.target.checked }));
                  }}
                />
                Show finished and dropped
              </label>
            </>
          )}
          <span className="ml-auto text-xs text-muted tabular-nums">
            {mindCounter(view.nodes.length, total, today)}
          </span>
          <MindExportButton epochStart={epochStart} />
        </div>
        <MindPulse mind={status.data?.mind} now={tick} />

        {tab === 'habits' ? (
          <div className="mind-stage rounded-2xl border border-white/5 p-2">
            <MindHabitsList
              nodes={model.nodes.values()}
              people={model.people}
              now={tick}
              onSelect={openNode}
            />
          </div>
        ) : tab === 'timeline' ? (
          <MindTimelinePanel people={model.people} onSelectNode={openNode} />
        ) : tab === 'list' ? (
          <div className="mind-stage rounded-2xl border border-white/5 p-2">
            <MindNodeTable
              nodes={listNodes}
              people={people}
              sort={sort}
              now={tick}
              onSort={(key) => {
                setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));
              }}
              onSelect={openNode}
            />
          </div>
        ) : (
          <div className="mind-stage relative h-[calc(100vh-13rem)] min-h-[560px] overflow-hidden rounded-2xl border border-white/5">
            <div
              className={`absolute inset-y-0 left-0 transition-[right] duration-500 ease-out motion-reduce:transition-none ${
                drawerOpen ? 'right-0 xl:right-[392px]' : 'right-0'
              }`}
            >
              <MindGraph
                view={view}
                now={now}
                selectedId={selectedId}
                highlights={highlights}
                floating={replay !== null || paused !== null ? [] : floating}
                onSelect={setSelectedId}
                clock={clock}
                fitSignal={fitSignal}
                bottomReserve={showBar ? REPLAY_BAR_PX : 12}
              />
            </div>

            {total === 0 && replay === null && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <MindEmptyExplanation name={name} />
              </div>
            )}

            <div
              className={`pointer-events-none absolute top-4 left-4 flex flex-col items-start gap-2 ${
                showBar ? 'bottom-[104px]' : 'bottom-4'
              }`}
            >
              <div className="mind-glass pointer-events-auto p-2">
                <MindLegend
                  selected={filters.types}
                  counts={counts}
                  people={view.people.length}
                  onToggle={toggleType}
                />
              </div>
              {showThoughts ? (
                <aside className="mind-glass mind-drawer-enter pointer-events-auto flex min-h-0 w-80 max-w-[calc(100vw-4rem)] flex-1 flex-col overflow-hidden">
                  <header className="flex items-center gap-2 border-b border-white/5 px-3 py-2.5">
                    <h2 className="text-[11px] font-semibold tracking-[0.08em] text-[#8a90a6] uppercase">
                      Stream of consciousness
                    </h2>
                    <span className="text-[11px] text-[#5d6378]">· {streamLabel}</span>
                    <button
                      type="button"
                      className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-[#8a90a6] hover:bg-white/10 hover:text-[#e6e8f0]"
                      aria-label="Collapse the stream"
                      aria-expanded={true}
                      onClick={() => {
                        setShowThoughts(false);
                      }}
                    >
                      <IconChevron className="size-4 rotate-180" />
                    </button>
                  </header>
                  <div className="flex-1 overflow-y-auto px-3">
                    {thoughtsQuery.isPending ? (
                      <Spinner />
                    ) : thoughtsQuery.isError ? (
                      <p className="py-4 text-sm text-[#8a90a6]">
                        {errorMessage(thoughtsQuery.error)}
                      </p>
                    ) : (
                      <>
                        <ThoughtList
                          thoughts={shownThoughts}
                          people={model.people}
                          titles={titles}
                          types={types}
                          now={tick}
                          onSelectNode={setSelectedId}
                        />
                        {nextBefore !== null && (
                          <div className="py-3 text-center">
                            <button
                              type="button"
                              disabled={loadingOlder}
                              className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-[#c4c8d8] hover:bg-white/5 disabled:opacity-50"
                              onClick={loadOlder}
                            >
                              {loadingOlder ? 'Loading…' : 'Older thoughts'}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </aside>
              ) : (
                <button
                  type="button"
                  className="mind-glass pointer-events-auto flex w-10 flex-col items-center gap-2.5 py-3 text-[#8a90a6] transition-colors duration-300 hover:text-[#e6e8f0]"
                  aria-label="Show the stream of consciousness"
                  aria-expanded={false}
                  onClick={() => {
                    setShowThoughts(true);
                  }}
                >
                  <IconChevron className="size-4" />
                  <IconBubble className="size-4" />
                  <span className="rotate-180 text-xs whitespace-nowrap [writing-mode:vertical-rl]">
                    Stream · {streamLabel}
                  </span>
                </button>
              )}
            </div>

            <div
              className={`absolute top-4 flex items-center gap-2 transition-[right] duration-500 ease-out motion-reduce:transition-none ${
                drawerOpen ? 'right-4 sm:right-[404px]' : 'right-4'
              }`}
            >
              <button
                type="button"
                className="mind-icon-btn"
                aria-label={replay !== null ? 'Back to live' : 'Replay her history'}
                title={replay !== null ? 'Back to live' : 'Replay her history'}
                aria-pressed={replay !== null}
                disabled={replay === null && (replayLoading || total === 0)}
                onClick={() => {
                  if (replay !== null) setReplay(null);
                  else startReplay();
                }}
              >
                <IconHistory className="size-4" />
              </button>
              <button
                type="button"
                className="mind-icon-btn"
                aria-label={showThoughts ? 'Hide thoughts' : 'Show thoughts'}
                title={showThoughts ? 'Hide thoughts' : 'Show thoughts'}
                aria-pressed={showThoughts}
                onClick={() => {
                  setShowThoughts((s) => !s);
                }}
              >
                <IconBubble className="size-4" />
              </button>
              <button
                type="button"
                className="mind-icon-btn"
                aria-label="Fit the graph to the screen"
                title="Fit to screen"
                onClick={() => {
                  setFitSignal((n) => n + 1);
                }}
              >
                <IconFit className="size-4" />
              </button>
              <LivePill
                status={stream.status}
                paused={paused !== null}
                replaying={replay !== null}
                onToggle={() => {
                  setPaused((p) => (p !== null ? null : freeze(model)));
                }}
              />
            </div>

            {drawerOpen && (
              <aside
                className={`mind-glass mind-drawer-enter absolute top-4 right-4 z-30 w-[376px] max-w-[calc(100%-2rem)] overflow-y-auto p-5 shadow-2xl ${
                  showBar ? 'bottom-[104px]' : 'bottom-4'
                }`}
                aria-label="Node details"
              >
                {detailQuery.isPending ? (
                  <Spinner />
                ) : detailQuery.isError ? (
                  <div className="flex items-start gap-2">
                    <p className="flex-1 text-sm text-[#8a90a6]">
                      {detailQuery.error instanceof Error &&
                      'status' in detailQuery.error &&
                      detailQuery.error.status === 404
                        ? 'This node is no longer in her mind.'
                        : errorMessage(detailQuery.error)}
                    </p>
                    <button
                      type="button"
                      className="mind-icon-btn size-8"
                      aria-label="Close the node details"
                      onClick={() => {
                        setSelectedId(null);
                      }}
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <MindNodeDetailWithUndo
                    detail={detailQuery.data}
                    people={model.people}
                    titles={titles}
                    now={tick}
                    onSelectNode={setSelectedId}
                    onClose={() => {
                      setSelectedId(null);
                    }}
                  />
                )}
              </aside>
            )}

            {showBar && (
              <div className="mind-glass absolute inset-x-4 bottom-4 z-20 flex items-center gap-4 px-4 py-3 text-xs text-[#c4c8d8]">
                {replay === null ? (
                  <>
                    <span className="text-[#8a90a6]">
                      {replayLoading ? 'Loading the event log…' : 'The replay could not start.'}
                    </span>
                    {replayError !== null && <span className="text-red-300">{replayError}</span>}
                    {replayError !== null && (
                      <button
                        type="button"
                        className="ml-auto rounded-lg border border-white/10 px-3 py-1.5 text-[#e6e8f0] hover:bg-white/5"
                        onClick={() => {
                          setReplayError(null);
                        }}
                      >
                        Close
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[#8b7cf6] text-white shadow-[0_0_24px_rgb(139_124_246/0.45)] transition-colors hover:bg-[#9d90f8]"
                      aria-label={replay.playing ? 'Pause the replay' : 'Play the replay'}
                      onClick={() => {
                        if (replay.index >= replay.replay.length) {
                          replay.replay.seek(0);
                          setReplay({ ...replay, index: 0, playing: true });
                        } else setReplay({ ...replay, playing: !replay.playing });
                      }}
                    >
                      {replay.playing ? (
                        <IconPause className="size-4" />
                      ) : (
                        <IconPlay className="size-4" />
                      )}
                    </button>
                    <select
                      aria-label="Replay speed"
                      value={replay.speed}
                      className="shrink-0 py-1 text-xs"
                      onChange={(e) => {
                        const v = SPEEDS.find((s) => String(s) === e.target.value);
                        if (v !== undefined)
                          setReplay((r) => (r === null ? r : { ...r, speed: v }));
                      }}
                    >
                      {SPEEDS.map((s) => (
                        <option key={s} value={s}>
                          {s}× events/s
                        </option>
                      ))}
                    </select>
                    <div className="relative min-w-40 flex-1 pb-5">
                      <input
                        type="range"
                        aria-label="Replay position"
                        min={0}
                        max={replay.replay.length}
                        value={replay.index}
                        onChange={(e) => {
                          seekTo(Number(e.target.value), false);
                        }}
                        className="relative z-10 w-full border-none bg-transparent p-0 accent-[#8b7cf6] shadow-none"
                      />
                      <svg
                        className="pointer-events-none absolute inset-x-0 top-[20px] h-7 w-full overflow-visible"
                        aria-hidden="true"
                      >
                        {ticks.ticks.map((t, i) => {
                          const h = 3 + 7 * t.weight;
                          const played =
                            replay.replay.length > 0 && t.at <= replay.index / replay.replay.length;
                          return (
                            <rect
                              key={i}
                              x={`${(t.at * 100).toFixed(2)}%`}
                              y={10 - h}
                              width="1"
                              height={h.toFixed(1)}
                              fill={played ? '#8b7cf6' : 'rgb(255 255 255 / 0.22)'}
                            />
                          );
                        })}
                        {ticks.labels.map((l) => (
                          <text
                            key={l.t}
                            x={`${(l.at * 100).toFixed(2)}%`}
                            y="24"
                            textAnchor="middle"
                            fontSize="10"
                            fill="#8a90a6"
                          >
                            {shortDate(l.t)}
                          </text>
                        ))}
                      </svg>
                    </div>
                    <span className="shrink-0 text-[#e6e8f0] tabular-nums">
                      {formatInt(replay.index)} / {formatInt(replay.replay.length)}
                      {replayAt !== null && (
                        <span className="text-[#8a90a6]"> · {shortDateTime(replayAt)}</span>
                      )}
                    </span>
                    {replay.capped && (
                      <span className="shrink-0 text-amber-300">
                        Only the first {formatInt(REPLAY_EVENT_CAP)} events are replayed.
                      </span>
                    )}
                    <button
                      type="button"
                      className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-3 py-1.5 font-medium text-emerald-300 transition-colors hover:bg-emerald-400/20"
                      onClick={() => {
                        setReplay(null);
                      }}
                    >
                      <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                      Back to live
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {stream.error !== null && stream.status !== 'live' && replay === null && (
          <p className="text-xs text-zinc-500">Live updates: {stream.error}</p>
        )}
      </div>
    </>
  );
}

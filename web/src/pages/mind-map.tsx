import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Select } from '../components/kit/controls';
import { IconSearch } from '../components/icons';
import { KindIcon, MindMapView } from '../components/mind-map-view';
import { MindNodePanel } from '../components/mind-node-panel';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import { isMindUnsupported, mindGraphSchema, mindKeys } from '../lib/mind';
import {
  findInMind,
  KIND_LABEL,
  kindsOf,
  layoutMindMap,
  DEFAULT_KINDS,
  MAP_KINDS,
  MAP_TIMES,
  neighbours,
  timeOf,
  workingOnOf,
  type MapKind,
  type MapTime,
} from '../lib/mind-map';
import { mind2Keys, mindStimuliSchema } from '../lib/mind2';
import { NODE_PARAM } from '../lib/node-links';
import { useStatus } from '../lib/persona-name';
import { useNow, usePeopleList } from '../lib/shell-data';

/*
 * Mind: her mind as a map. Topic bubbles with their names, nodes by kind, the recent ones ringed,
 * what she works on now filled, the finished ones hidden unless the time select asks. Find
 * instead of lists; the kind toggles; zoom. A node opens its drawer beside the map (a sheet on a
 * phone). The state lives in the address (`?node=`, `?kinds=`, `?time=`, `?q=`), so links from
 * Home, Content and the old Mind pages land on the right node or filter.
 */

/** The kind a `?find=` value names, or null. */
function kindsOfOne(param: string | null): MapKind | null {
  return MAP_KINDS.find((k) => k === param) ?? null;
}

export function MindMapPage() {
  const [params, setParams] = useSearchParams();
  const now = useNow(60_000);
  const graph = useQuery({
    queryKey: mindKeys.graph,
    queryFn: ({ signal }) => getJson('/api/v1/mind/graph', mindGraphSchema, {}, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  const stimuli = useQuery({
    queryKey: mind2Keys.stimuli,
    queryFn: ({ signal }) => getJson('/api/v1/mind/stimuli', mindStimuliSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 15_000,
  });
  const status = useStatus();
  const people = usePeopleList();
  const ownerId = people.data?.items.find((p) => p.isOwner)?.id ?? null;
  const workingOn = workingOnOf(stimuli.data?.running, status.data?.now?.research);

  const selected = params.get(NODE_PARAM);
  const kinds = useMemo(() => kindsOf(params.get('kinds')), [params]);
  const time = timeOf(params.get('time'));
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [focus, setFocus] = useState<string | null>(null);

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

  const data = graph.data;
  // The layout moves when the graph or the filters change; the clock only once an hour (the ring
  // of what moved in the last day), never every minute.
  const hour = Math.floor(now / 3_600_000) * 3_600_000;
  const map = useMemo(
    () =>
      data === undefined
        ? null
        : layoutMindMap(
            data,
            { kinds, time },
            { now: hour, workingOn, ownerId, include: selected },
          ),
    [data, kinds, time, hour, workingOn, ownerId, selected],
  );
  const nodes = useMemo(() => new Map((data?.nodes ?? []).map((n) => [n.id, n])), [data]);
  const shownSelected = selected !== null ? (map?.shownAs.get(selected) ?? selected) : null;
  const lit = useMemo(
    () => (map !== null && shownSelected !== null ? neighbours(map, shownSelected) : null),
    [map, shownSelected],
  );
  // "+N more" of a kind bubble opens Find with every node of that kind.
  const findKind = kindsOfOne(params.get('find'));
  const hits = useMemo(
    () =>
      data === undefined
        ? []
        : findInMind(data, query, {
            now,
            workingOn,
            ownerId,
            kind: findKind,
            limit: findKind !== null ? 60 : 8,
          }),
    [data, query, now, workingOn, ownerId, findKind],
  );
  const personName = useCallback(
    (id: string) =>
      id === ownerId ? 'You' : (data?.people.find((p) => p.id === id)?.name ?? null),
    [data, ownerId],
  );
  const open = useCallback(
    (id: string) => {
      set({ [NODE_PARAM]: id });
    },
    [set],
  );
  const toggle = (k: MapKind): void => {
    const next = new Set(kinds);
    if (next.has(k) && next.size > 1) next.delete(k);
    else next.add(k);
    const same = next.size === DEFAULT_KINDS.length && DEFAULT_KINDS.every((d) => next.has(d));
    set({ kinds: same ? null : MAP_KINDS.filter((m) => next.has(m)).join(',') });
  };

  return (
    <div className="y-mind" data-open={selected !== null ? 'true' : undefined}>
      <div className="y-gbar">
        <div className="y-find">
          <IconSearch className="size-4" />
          <input
            type="search"
            className="y-control"
            placeholder="Find"
            aria-label="Find in her mind"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              set({ q: e.target.value });
            }}
          />
          {findKind !== null && (
            <button
              type="button"
              className="y-find-kind"
              aria-label={`Stop showing only ${KIND_LABEL[findKind].many}`}
              onClick={() => {
                set({ find: null });
              }}
            >
              {KIND_LABEL[findKind].many} ×
            </button>
          )}
          {hits.length > 0 && (
            <ul className="y-hits" aria-label="Found">
              {hits.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    data-kind={h.kind}
                    onClick={() => {
                      open(h.id);
                      setFocus(h.id);
                      setQuery('');
                      set({ q: null, find: null, [NODE_PARAM]: h.id });
                    }}
                  >
                    <KindIcon kind={h.kind} className="size-4" />
                    <span className="min-w-0 flex-1 truncate">{h.title}</span>
                    {h.when !== '' && <span className="y-d">{h.when}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="y-types" role="group" aria-label="Show">
          {MAP_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              data-kind={k}
              aria-pressed={kinds.has(k)}
              onClick={() => {
                toggle(k);
              }}
            >
              <KindIcon kind={k} className="size-4" />
              <span className="max-lg:sr-only">{KIND_LABEL[k].many}</span>
            </button>
          ))}
        </div>
        <Select<MapTime>
          label="Time"
          value={time}
          options={MAP_TIMES.map((t) => ({ value: t.value, label: t.label }))}
          onChange={(v) => {
            set({ time: v === 'now' ? null : v });
          }}
        />
      </div>
      {graph.isError ? (
        <p className="y-mind-note">
          {isMindUnsupported(graph.error)
            ? 'Her mind is not visible on this core: update yuki-core.'
            : 'Her mind did not load.'}
        </p>
      ) : map === null ? (
        <p className="y-mind-note">Loading…</p>
      ) : map.nodes.length === 0 ? (
        <p className="y-mind-note">Nothing here with these filters.</p>
      ) : (
        <MindMapView
          map={map}
          selected={shownSelected}
          lit={lit}
          focusId={focus ?? (selected !== null ? shownSelected : null)}
          rightInset={440}
          onSelect={open}
          onMore={(k) => {
            set({ find: k });
          }}
        />
      )}
      {selected !== null && (
        <MindNodePanel
          key={selected}
          id={shownSelected ?? selected}
          nodes={nodes}
          workingOn={workingOn}
          personName={personName}
          onOpen={open}
          onClose={() => {
            set({ [NODE_PARAM]: null });
          }}
        />
      )}
    </div>
  );
}

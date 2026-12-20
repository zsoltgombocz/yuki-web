import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { ItemIcon, Marked } from '../components/command-palette';
import { Avatar } from '../components/kit/chips';
import { SearchBox } from '../components/kit/controls';
import { TableMessage } from '../components/kit/data-table';
import { ErrorState } from '../components/ui';
import { getJson } from '../lib/api';
import { isRouteUnsupported } from '../lib/core-support';
import { useUrlFilters } from '../lib/filters';
import {
  hitCount,
  hitHref,
  PAGE_LIMIT,
  SEARCH_GROUPS,
  SEARCH_MIN_CHARS,
  searchKeys,
  searchResultSchema,
  seeAllHref,
  type SearchGroup,
  type SearchHit,
  type SearchResult,
} from '../lib/search';
import { useNow } from '../lib/shell-data';
import { relativeTime } from '../lib/time';
import { NeedsNewerCore } from './people';

const KEYS = ['q', 'group'] as const;

function HitRow({
  group,
  hit,
  q,
  now,
}: {
  group: SearchGroup;
  hit: SearchHit;
  q: string;
  now: number;
}) {
  const meta = [
    group !== 'people' && hit.personName !== null ? hit.personName : null,
    hit.kind !== '' && group !== 'people' ? hit.kind.replace(/_/g, ' ') : null,
  ].filter((x): x is string => x !== null && x.trim() !== '');
  return (
    <li>
      <Link
        to={hitHref(group, hit)}
        className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-hover"
      >
        {group === 'people' || group === 'messages' ? (
          <Avatar name={hit.personName ?? hit.title} />
        ) : (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-control text-muted">
            <ItemIcon type={group} />
          </span>
        )}
        <span className="min-w-0 flex-1 text-[13px] leading-snug">
          <span className="block break-words">
            <Marked text={hit.title} query={q} />
          </span>
          {hit.snippet !== null && hit.snippet.trim() !== '' && hit.snippet !== hit.title && (
            <span className="line-clamp-2 block break-words text-muted">
              <Marked text={hit.snippet} query={q} />
            </span>
          )}
          {meta.length > 0 && (
            <span className="block text-[11.5px] text-subtle">{meta.join(' · ')}</span>
          )}
        </span>
        {hit.when !== null && (
          <span className="shrink-0 text-[11.5px] text-muted tabular-nums">
            {relativeTime(hit.when, now)}
          </span>
        )}
      </Link>
    </li>
  );
}

/** The results of one group as a card with "see all". */
export function SearchGroupCard({
  group,
  title,
  hits,
  q,
  now,
}: {
  group: SearchGroup;
  title: string;
  hits: readonly SearchHit[];
  q: string;
  now: number;
}) {
  return (
    <section className="y-card p-4" aria-label={title}>
      <header className="mb-2 flex items-center justify-between gap-2">
        <h2 className="y-card-title">
          {title} <span className="font-normal text-muted tabular-nums">{hits.length}</span>
        </h2>
        <Link to={seeAllHref(group, q)} className="text-[12.5px] text-brand-fg hover:underline">
          {group === 'mindNodes' ? 'Open Mind →' : 'See all →'}
        </Link>
      </header>
      <ul className="-mx-2 flex flex-col">
        {hits.map((h) => (
          <HitRow key={h.id} group={group} hit={h} q={q} now={now} />
        ))}
      </ul>
    </section>
  );
}

/** The results, filtered to one group or all of them (pure; tested). */
export function SearchResults({
  result,
  q,
  group,
  now,
}: {
  result: SearchResult;
  q: string;
  group: SearchGroup | '';
  now: number;
}) {
  const groups = SEARCH_GROUPS.filter(
    (g) => (group === '' || g.key === group) && result[g.key].length > 0,
  );
  if (groups.length === 0)
    return (
      <section className="y-card">
        <TableMessage icon="empty" title={`Nothing matches “${q}”`} text="Try another word." />
      </section>
    );
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {groups.map((g) => (
        <SearchGroupCard
          key={g.key}
          group={g.key}
          title={g.title}
          hits={result[g.key]}
          q={q}
          now={now}
        />
      ))}
    </div>
  );
}

function isGroup(v: string): v is SearchGroup {
  return SEARCH_GROUPS.some((g) => g.key === v);
}

/**
 * Search results: everything that matches a text, grouped (people, runs, messages, memories,
 * promises, mind), with a tab per group and its count. Each hit opens its entity.
 */
export function SearchPage() {
  const now = useNow();
  const { filters, setFilters } = useUrlFilters(KEYS);
  const q = filters.q.trim();
  const [draft, setDraft] = useState(filters.q);
  const group = isGroup(filters.group) ? filters.group : '';
  const enabled = q.length >= SEARCH_MIN_CHARS;
  const search = useQuery({
    queryKey: searchKeys.query(q, PAGE_LIMIT),
    queryFn: ({ signal }) =>
      getJson('/api/v1/search', searchResultSchema, { q, limit: PAGE_LIMIT }, signal),
    enabled,
    retry: false,
  });
  const unsupported = search.isError && isRouteUnsupported(search.error);
  const result = search.data;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">
            {q === '' ? 'Search' : `Results for “${q}”`}
          </h1>
          <p className="mt-0.5 text-[13px] text-muted">
            {result !== undefined && enabled
              ? `${hitCount(result)} results · at most ${PAGE_LIMIT} per group`
              : 'People, runs, messages, memories, promises and her mind'}
          </p>
        </div>
        <SearchBox
          label="Search everything"
          placeholder="Search everything…"
          value={draft}
          className="w-72"
          onChange={(v) => {
            setDraft(v);
            setFilters({ q: v });
          }}
        />
      </div>
      {unsupported ? (
        <NeedsNewerCore what="Searching everything" />
      ) : !enabled ? (
        <p className="text-[13px] text-muted">
          Type at least {SEARCH_MIN_CHARS} characters to search.
        </p>
      ) : search.isError ? (
        <ErrorState error={search.error} onRetry={() => void search.refetch()} />
      ) : result === undefined ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="y-skeleton h-40" />
          ))}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Group">
            {[{ key: '' as const, title: 'All' }, ...SEARCH_GROUPS].map((g) => {
              const n = g.key === '' ? hitCount(result) : result[g.key].length;
              return (
                <button
                  key={g.key || 'all'}
                  type="button"
                  role="radio"
                  aria-checked={group === g.key}
                  onClick={() => {
                    setFilters({ group: g.key });
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
                    group === g.key
                      ? 'border-brand/50 bg-brand-soft text-fg'
                      : 'border-line bg-control text-muted hover:text-fg'
                  }`}
                >
                  {g.title}
                  <span className="tabular-nums opacity-70">{n}</span>
                </button>
              );
            })}
          </div>
          <SearchResults result={result} q={q} group={group} now={now} />
        </>
      )}
    </div>
  );
}

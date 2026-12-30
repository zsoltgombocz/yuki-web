import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Marked } from '../components/command-palette';
import { IconSearch } from '../components/icons';
import { SearchBox } from '../components/kit/controls';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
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
    hit.when !== null ? relativeTime(hit.when, now) : null,
  ].filter((x): x is string => x !== null && x.trim() !== '');
  return (
    <li className="y-row" data-tight="true">
      <div className="y-rt">
        <Link to={hitHref(group, hit)} className="y-t">
          <Marked text={hit.title} query={q} />
        </Link>
        {meta.length > 0 && <span className="y-d max-w-[45%] text-right">{meta.join(' · ')}</span>}
      </div>
      {hit.snippet !== null && hit.snippet.trim() !== '' && hit.snippet !== hit.title && (
        <p className="y-m line-clamp-2 [overflow-wrap:anywhere]">
          <Marked text={hit.snippet} query={q} />
        </p>
      )}
    </li>
  );
}

/** The results of one group: a section with its count, the hits in a card, and "see all". */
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
    <section className="y-sec" aria-label={title}>
      <h2 className="y-h2">
        {title} <span className="y-h2-n">{hits.length}</span>
      </h2>
      <ul className="y-card">
        {hits.map((h) => (
          <HitRow key={h.id} group={group} hit={h} q={q} now={now} />
        ))}
      </ul>
      <div>
        <Link to={seeAllHref(group, q)} className="y-btn" data-variant="ghost">
          {group === 'mindNodes' ? 'Open Mind' : `See all ${title.toLowerCase()}`}
        </Link>
      </div>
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
      <EmptyCard icon={<IconSearch className="size-[26px]" />} title={`Nothing matches “${q}”`}>
        Try another word.
      </EmptyCard>
    );
  return (
    <>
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
    </>
  );
}

function isGroup(v: string): v is SearchGroup {
  return SEARCH_GROUPS.some((g) => g.key === v);
}

/**
 * Search results: everything that matches a text, grouped (people, runs, messages, memories,
 * promises, mind), with a chip per group and its count. Each hit opens its entity.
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

  const chips = result !== undefined && enabled && !unsupported && (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind">
      {[
        { key: '' as const, title: 'Everything' },
        // A kind without results is no use as a filter (unless it is the one chosen).
        ...SEARCH_GROUPS.filter((g) => result[g.key].length > 0 || group === g.key),
      ].map((g) => {
        const n = g.key === '' ? null : result[g.key].length;
        return (
          <button
            key={g.key || 'all'}
            type="button"
            className="y-chipbtn"
            aria-pressed={group === g.key}
            onClick={() => {
              setFilters({ group: g.key });
            }}
          >
            {g.title}
            {n !== null && <i>{n}</i>}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Search</h1>
          <p className="y-sub">
            {result !== undefined && enabled ? (
              <>
                <b className="font-semibold text-fg">{hitCount(result)} results</b> for “{q}”, at
                most {PAGE_LIMIT} of each kind.
              </>
            ) : (
              'People, runs, messages, memories, promises and her mind.'
            )}
          </p>
        </div>
        <div className="y-tools">
          <SearchBox
            label="Search everything"
            placeholder="Search everything…"
            value={draft}
            className="w-72 max-md:w-full"
            onChange={(v) => {
              setDraft(v);
              setFilters({ q: v });
            }}
          />
        </div>
      </div>
      {chips}
      {unsupported ? (
        <NeedsNewerCore what="Searching everything" />
      ) : !enabled ? (
        <EmptyCard icon={<IconSearch className="size-[26px]" />} title="What are you looking for?">
          Type at least {SEARCH_MIN_CHARS} characters to search.
        </EmptyCard>
      ) : search.isError ? (
        <LoadFailed what="The results" error={search.error} onRetry={() => void search.refetch()} />
      ) : result === undefined ? (
        ['People', 'Runs', 'Memories'].map((t) => (
          <section key={t} className="y-sec">
            <h2 className="y-h2">{t}</h2>
            <SkeletonRows rows={2} tight label={`Loading the ${t.toLowerCase()}`} />
          </section>
        ))
      ) : (
        <SearchResults result={result} q={q} group={group} now={now} />
      )}
    </div>
  );
}

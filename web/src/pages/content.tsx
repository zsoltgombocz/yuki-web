import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ContentBoard,
  ContentFilterBar,
  ContentNeedsNewerCore,
  NewContentForm,
} from '../components/content-board';
import { DoNowStrip } from '../components/content-do-now';
import { ContentPanel } from '../components/content-item';
import { DetailDrawer } from '../components/kit/drawer';
import { ErrorState } from '../components/ui';
import { contentListQuery, NO_CONTENT_FILTERS, type ContentFilters } from '../lib/content';
import { isRouteUnsupported } from '../lib/core-support';
import { useDrawer } from '../lib/drawer';
import { usePersonaName } from '../lib/persona-name';
import { useNow } from '../lib/shell-data';

/**
 * Content: her posts, threads and replies for X (and her video ideas, which keep their production).
 * On top only what needs you now, each with one button; then three lanes (what waits for your
 * review, what is approved and ready for you to post, what is out there), her ideas, what she is
 * drafting and what is closed below. An item opens in the
 * drawer (its own URL: `?content=`) with its versions, checks, history and your moves. Nothing is
 * posted by her: you copy the approved text, post it yourself and record the link.
 */
export function ContentPage() {
  const name = usePersonaName();
  const now = useNow();
  const drawer = useDrawer('content');
  const list = useQuery(contentListQuery());
  const [filters, setFilters] = useState<ContentFilters>(NO_CONTENT_FILTERS);
  const unsupported = list.isError && isRouteUnsupported(list.error);
  const compact = drawer.openId !== null;

  return (
    <div
      className={`grid gap-5 ${compact ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,640px)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Content</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            What {name} wants to post on X. You approve the exact text, post it yourself and record
            the link.
          </p>
        </div>
        {!unsupported && list.data !== undefined && (
          <DoNowStrip list={list.data} onOpen={drawer.open} />
        )}
        {!unsupported && (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <NewContentForm />
            {list.data !== undefined && list.data.items.length > 0 && (
              <ContentFilterBar items={list.data.items} filters={filters} onChange={setFilters} />
            )}
          </div>
        )}
        {unsupported ? (
          <ContentNeedsNewerCore />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.isPending ? (
          <div className="y-skeleton h-48 w-full" aria-label="Loading the content" />
        ) : (
          <ContentBoard
            list={list.data}
            filters={filters}
            now={now}
            selectedId={drawer.openId}
            onOpen={drawer.open}
          />
        )}
      </div>
      {drawer.openId !== null && !unsupported && (
        <DetailDrawer label={`Content ${drawer.openId}`} onClose={drawer.close}>
          <ContentPanel id={drawer.openId} />
        </DetailDrawer>
      )}
    </div>
  );
}

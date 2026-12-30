import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ContentBoard,
  ContentFilterBar,
  ContentNeedsNewerCore,
  NewContentForm,
} from '../components/content-board';
import { ContentPanel } from '../components/content-item';
import { DetailDrawer } from '../components/kit/drawer';
import { ErrorState } from '../components/ui';
import { contentListQuery, NO_CONTENT_FILTERS, type ContentFilters } from '../lib/content';
import { isRouteUnsupported } from '../lib/core-support';
import { useDrawer } from '../lib/drawer';
import { usePersonaName } from '../lib/persona-name';
import { useNow } from '../lib/shell-data';

/**
 * Content: her posts, threads and replies for X, and the accounts she wants to follow (and her
 * video ideas, which keep their production). First what needs you, each with its one move
 * (approve the exact text, post it and record the link, say whether you followed an account, draft
 * an idea); then what she is writing, what is out there with its numbers, and what is closed. An
 * item opens in the drawer (its own URL: `?content=`) with its text, checks, history and your
 * moves. Nothing is posted by her: you post the approved text yourself and record the link.
 */
export function ContentPage() {
  const name = usePersonaName();
  const now = useNow();
  const drawer = useDrawer('content');
  const list = useQuery(contentListQuery());
  const [filters, setFilters] = useState<ContentFilters>(NO_CONTENT_FILTERS);
  const unsupported = list.isError && isRouteUnsupported(list.error);

  return (
    <div className="flex max-w-[1360px] flex-col gap-7">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Content</h1>
          <p className="y-sub">
            What {name} wants to put on X, and who she wants to follow. You approve the exact text
            and post it yourself.
          </p>
        </div>
        {!unsupported && (
          <>
            {list.data !== undefined && list.data.items.length > 0 && (
              <ContentFilterBar items={list.data.items} filters={filters} onChange={setFilters} />
            )}
            <NewContentForm />
          </>
        )}
      </div>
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
      {drawer.openId !== null && !unsupported && (
        <DetailDrawer overlay label={`Content ${drawer.openId}`} onClose={drawer.close}>
          <ContentPanel id={drawer.openId} />
        </DetailDrawer>
      )}
    </div>
  );
}

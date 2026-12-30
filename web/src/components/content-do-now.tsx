import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  activeApproval,
  approveBody,
  CONTENT_PATHS,
  contentDetailQuery,
  copyText,
  currentVersionOf,
  decideBody,
  doNowAction,
  doNowItems,
  inTheWorks,
  kindLabel,
  lengthFails,
  stateHint,
  versionMax,
  type ContentList,
  type ContentSummary,
} from '../lib/content';
import {
  ContentRequestStatus,
  ContentStatusBadge,
  FollowDecision,
  FollowLink,
  PlannedMark,
  PostOnX,
  PostsView,
  RecordUrlForm,
  useContentRequest,
} from './content-item';
import { useNow } from '../lib/shell-data';
import { CopyButton } from './kit/details-block';
import { ErrorState } from './ui';

/*
 * The top of the Content page: only what needs the owner now, each with one primary button
 * (approve the exact text shown; "I posted it, here is the link"; draft an idea; open it), and in
 * one line what is in the works and needs nothing from him. Every text is the model's or the
 * owner's: rendered as React text only.
 */

/** Approve the current version as shown, or open the item when it cannot be approved here. */
function ApproveNow({ id, onOpen }: { id: string; onOpen: () => void }) {
  // Shared with the item's drawer: fresh for a while, so opening both reads it once.
  const q = useQuery({ ...contentDetailQuery(id), staleTime: 30_000 });
  const req = useContentRequest();
  if (q.isPending) return <div className="y-skeleton h-10 w-full" aria-label="Loading the text" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const current = currentVersionOf(q.data.item, q.data.versions);
  // A private version (approving makes it public) or one that is too long is decided in the item.
  const blocker =
    current === null
      ? 'no version yet'
      : !q.data.allowed.includes('approve')
        ? 'not approvable now'
        : lengthFails(current)
          ? 'a post is too long for X'
          : current.label === 'private'
            ? 'written from private context'
            : null;
  return (
    <div className="flex flex-col gap-2">
      {current !== null && <PostsView posts={current.posts} max={versionMax(current)} />}
      <div className="flex flex-wrap items-center gap-2">
        {blocker === null && current !== null ? (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="primary"
            disabled={req.busy}
            onClick={() => {
              req.send(CONTENT_PATHS.approve, approveBody(id, current));
            }}
          >
            Approve this text
          </button>
        ) : (
          <>
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="primary"
              onClick={onOpen}
            >
              Review
            </button>
            <span className="text-[12px] text-muted">{blocker}</span>
          </>
        )}
      </div>
      <ContentRequestStatus req={req} />
    </div>
  );
}

/** Copy the approved text, then "I posted it, here is the link" opens the field for the link. */
function RecordNow({ id }: { id: string }) {
  // Shared with the item's drawer: fresh for a while, so opening both reads it once.
  const q = useQuery({ ...contentDetailQuery(id), staleTime: 30_000 });
  const [open, setOpen] = useState(false);
  if (q.isPending) return <div className="y-skeleton h-8 w-full" aria-label="Loading the text" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const approval = activeApproval(q.data.approvals);
  const version =
    approval === null ? null : (q.data.versions.find((v) => v.id === approval.versionId) ?? null);
  if (approval === null || version === null)
    return <p className="text-[12px] text-muted">No approved version to post.</p>;
  return (
    <div className="flex flex-col gap-2">
      <PostOnX posts={version.posts} item={q.data.item} replyTo={version.targetUrl} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          aria-expanded={open}
          disabled={!q.data.allowed.includes('publish')}
          onClick={() => {
            setOpen(!open);
          }}
        >
          I posted it, here is the link
        </button>
        <CopyButton
          text={copyText(version.posts)}
          label={version.posts.length > 1 ? 'Copy the thread' : 'Copy the text'}
        />
      </div>
      {open && <RecordUrlForm itemId={id} approvalId={approval.id} />}
    </div>
  );
}

/** Accept an idea (she drafts it). */
function DraftNow({ id, onOpen }: { id: string; onOpen: () => void }) {
  const req = useContentRequest();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant="primary"
          disabled={req.busy}
          onClick={() => {
            req.send(CONTENT_PATHS.decide, decideBody(id, 'accept'));
          }}
        >
          Draft it
        </button>
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant="ghost"
          onClick={onOpen}
        >
          Open
        </button>
      </div>
      <ContentRequestStatus req={req} />
    </div>
  );
}

function DoNowRow({
  item,
  now,
  onOpen,
}: {
  item: ContentSummary;
  now: number;
  onOpen: (id: string) => void;
}) {
  const action = doNowAction(item);
  const open = (): void => {
    onOpen(item.id);
  };
  return (
    <li className="flex flex-col gap-2 border-b border-line px-3 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 truncate text-left text-[13.5px] font-semibold hover:underline"
          onClick={open}
        >
          {item.title === '' ? '(untitled)' : item.title}
        </button>
        <PlannedMark item={item} now={now} />
        <span className="text-[12px] text-muted">{kindLabel(item.kind)}</span>
        <ContentStatusBadge status={item.status} kind={item.kind} />
      </div>
      <p className="text-[12px] text-muted">{stateHint(item)}</p>
      {action === 'follow' ? (
        <div className="flex flex-col gap-2">
          {item.pitch !== '' && (
            <p className="text-[12.5px] break-words whitespace-pre-wrap">{item.pitch}</p>
          )}
          <FollowLink url={item.targetUrl} />
          <FollowDecision id={item.id} allowed={['accept', 'defer', 'reject']} />
        </div>
      ) : action === 'approve' ? (
        <ApproveNow id={item.id} onOpen={open} />
      ) : action === 'record' ? (
        <RecordNow id={item.id} />
      ) : action === 'decide' ? (
        <DraftNow id={item.id} onOpen={open} />
      ) : (
        <div>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="primary"
            onClick={open}
          >
            Open
          </button>
        </div>
      )}
    </li>
  );
}

/** "What you need to do now": the actionable items, then one line on what is in the works. */
export function DoNowStrip({ list, onOpen }: { list: ContentList; onOpen: (id: string) => void }) {
  const items = doNowItems(list.items);
  const now = useNow(60_000);
  const works = inTheWorks(list.counts);
  return (
    <section aria-label="What you need to do now" className="flex flex-col gap-2">
      <h2 className="text-[13px] font-semibold">
        What you need to do now{' '}
        <span className="font-normal text-muted tabular-nums">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="y-card px-3 py-2.5 text-[12.5px] text-muted">Nothing needs you.</p>
      ) : (
        <ul className="y-card overflow-hidden">
          {items.map((i) => (
            <DoNowRow key={i.id} item={i} now={now} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {works.length > 0 && (
        <p className="text-[12px] text-muted">
          In the works:{' '}
          {works.map((w, k) => (
            <span key={w.status}>
              {k > 0 && ' · '}
              <span className="font-medium text-fg">
                {String(w.count)} {w.status}
              </span>
              : {w.hint}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

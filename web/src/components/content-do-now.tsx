import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import {
  activeApproval,
  approveBody,
  checksPassed,
  CONTENT_PATHS,
  contentDetailQuery,
  contentImagePath,
  copyText,
  currentVersionOf,
  decideBody,
  doNowAction,
  kindLabel,
  lengthFails,
  sourceLabel,
  stateHint,
  versionMax,
  type ContentSummary,
} from '../lib/content';
import {
  ContentRequestStatus,
  ContentStatusBadge,
  FollowDecision,
  PlannedMark,
  PostOnX,
  PostsView,
  RecordUrlForm,
  useContentRequest,
} from './content-item';
import { CopyButton } from './kit/details-block';
import { RelTime } from './kit/rel-time';
import { ErrorState } from './ui';

/*
 * The rows of the Content page's "Needs you": each with the one move it asks for (approve the
 * exact text shown; post it on X and record the link; say whether you followed an account; draft
 * an idea), and the quieter rows of what is in the works, out there and closed. Every text is the
 * model's or the owner's: rendered as React text only.
 */

/** The title of an item as the button that opens it in the drawer. */
export function ItemTitle({
  item,
  onOpen,
}: {
  item: ContentSummary;
  onOpen: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className="y-t"
      onClick={() => {
        onOpen(item.id);
      }}
    >
      {item.title === '' ? '(untitled)' : item.title}
    </button>
  );
}

/** "post · 2 h ago": the kind and when it last moved. */
function KindWhen({ item, now }: { item: ContentSummary; now: number }) {
  return (
    <span className="y-d">
      {kindLabel(item.kind)} · <RelTime iso={item.updatedAt} now={now} />
    </span>
  );
}

/** Approve the current version as shown, or open the item when it cannot be approved here. */
function ApproveNow({
  item,
  now,
  onOpen,
}: {
  item: ContentSummary;
  now: number;
  onOpen: () => void;
}) {
  const id = item.id;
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
  const checks = current === null ? null : checksPassed(current);
  return (
    <div className="flex flex-col gap-2">
      {current !== null && (
        <PostsView
          posts={current.posts}
          max={versionMax(current)}
          foot={
            <>
              {checks !== null && (
                <span className={checks.passed === checks.total ? 'text-ok-fg' : 'text-bad-fg'}>
                  {String(checks.passed)} of {String(checks.total)} checks passed
                </span>
              )}
              <span>
                {current.label === 'private'
                  ? 'written from a private conversation'
                  : `from ${sourceLabel(item.source.type)}`}
              </span>
            </>
          }
        />
      )}
      <div className="y-acts">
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
        ) : null}
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant={blocker === null ? undefined : 'primary'}
          onClick={onOpen}
        >
          Review
        </button>
        {blocker !== null && <span className="y-d">{blocker}</span>}
        <KindWhen item={item} now={now} />
      </div>
      <ContentRequestStatus req={req} />
    </div>
  );
}

/**
 * The approved text, "Post on X" with the picture to add, "I posted it, here is the link" (opens
 * the field for the link) and copying the text.
 */
function RecordNow({ item }: { item: ContentSummary }) {
  const id = item.id;
  // Shared with the item's drawer: fresh for a while, so opening both reads it once.
  const q = useQuery({ ...contentDetailQuery(id), staleTime: 30_000 });
  const [open, setOpen] = useState(false);
  if (q.isPending) return <div className="y-skeleton h-8 w-full" aria-label="Loading the text" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const approval = activeApproval(q.data.approvals);
  const version =
    approval === null ? null : (q.data.versions.find((v) => v.id === approval.versionId) ?? null);
  if (approval === null || version === null)
    return <p className="y-m">No approved version to post.</p>;
  const image = q.data.item.image ?? null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-3.5">
        {image !== null && (
          <img
            src={contentImagePath(id)}
            alt={`The picture for ${item.title === '' ? 'this item' : item.title}`}
            className="aspect-[16/10] w-[132px] shrink-0 rounded-lg border border-line object-cover"
            loading="lazy"
          />
        )}
        <div className="min-w-0 flex-1">
          <PostsView posts={version.posts} max={versionMax(version)} />
        </div>
      </div>
      <PostOnX posts={version.posts} item={q.data.item} replyTo={version.targetUrl}>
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
      </PostOnX>
      {open && <RecordUrlForm itemId={id} approvalId={approval.id} />}
    </div>
  );
}

/** Accept an idea (she drafts it), or open it. */
function DraftNow({ id, onOpen, meta }: { id: string; onOpen: () => void; meta: ReactNode }) {
  const req = useContentRequest();
  return (
    <div className="flex flex-col gap-2">
      <div className="y-acts">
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
        <button type="button" className="y-btn" data-size="sm" onClick={onOpen}>
          Open
        </button>
        {meta}
      </div>
      <ContentRequestStatus req={req} />
    </div>
  );
}

/** The marks a row may carry beside its title: private, a picture, the planned day. */
function RowMarks({ item, now }: { item: ContentSummary; now: number }) {
  return (
    <>
      {item.label === 'private' && (
        <span className="y-badge" data-tone="warn">
          private
        </span>
      )}
      <PlannedMark item={item} now={now} />
    </>
  );
}

/**
 * One row of "Needs you", with the move its state asks for: a text to approve, one ready to post,
 * an account to follow, or one of her ideas.
 */
export function NeedsYouRow({
  item,
  now,
  selected,
  onOpen,
}: {
  item: ContentSummary;
  now: number;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const action = doNowAction(item);
  const open = (): void => {
    onOpen(item.id);
  };
  return (
    <article
      className="y-row"
      aria-label={item.title === '' ? '(untitled)' : item.title}
      aria-current={selected ? 'true' : undefined}
      data-attention={item.attention ? 'true' : undefined}
    >
      <div className="y-rt">
        <span>
          <ItemTitle item={item} onOpen={onOpen} />
        </span>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <RowMarks item={item} now={now} />
          <ContentStatusBadge status={item.status} kind={item.kind} />
        </span>
      </div>
      {action === 'approve' ? (
        <ApproveNow item={item} now={now} onOpen={open} />
      ) : action === 'record' ? (
        <RecordNow item={item} />
      ) : action === 'follow' ? (
        <>
          {item.pitch !== '' && <p className="y-said">“{item.pitch}”</p>}
          <FollowDecision
            id={item.id}
            allowed={['accept', 'defer', 'reject']}
            url={item.targetUrl}
          />
        </>
      ) : (
        <>
          {item.pitch !== '' && <p className="y-said">“{item.pitch}”</p>}
          {action === 'decide' ? (
            <DraftNow
              id={item.id}
              onOpen={open}
              meta={
                <span className="y-d">
                  {kindLabel(item.kind)} · from {sourceLabel(item.source.type)},{' '}
                  <RelTime iso={item.updatedAt} now={now} />
                </span>
              }
            />
          ) : (
            <div className="y-acts">
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                data-variant={action === null ? undefined : 'primary'}
                onClick={open}
              >
                Open
              </button>
              <span className="y-d">
                {stateHint(item)} · {kindLabel(item.kind)} ·{' '}
                <RelTime iso={item.updatedAt} now={now} />
              </span>
            </div>
          )}
        </>
      )}
    </article>
  );
}

/** A quiet row (in the works, followed, closed): its title, state and what that means. */
export function QuietRow({
  item,
  now,
  selected,
  onOpen,
  children,
}: {
  item: ContentSummary;
  now: number;
  selected: boolean;
  onOpen: (id: string) => void;
  /** Replaces the state's hint. */
  children?: ReactNode;
}) {
  return (
    <div
      className="y-row"
      data-tight="true"
      aria-label={item.title === '' ? '(untitled)' : item.title}
      aria-current={selected ? 'true' : undefined}
      data-attention={item.attention ? 'true' : undefined}
    >
      <div className="y-rt">
        <span>
          <ItemTitle item={item} onOpen={onOpen} />
        </span>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {item.attention && (
            <span className="y-badge" data-tone="warn" title="Needs you">
              new
            </span>
          )}
          <RowMarks item={item} now={now} />
          <ContentStatusBadge status={item.status} kind={item.kind} />
        </span>
      </div>
      <p className="y-m">
        {children ?? stateHint(item)}
        <span className="ml-2">
          <KindWhen item={item} now={now} />
        </span>
      </p>
    </div>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { postJson } from '../lib/api';
import { useNameCrumb } from '../lib/crumb';
import { useAuth } from '../lib/auth';
import {
  activeApproval,
  approveBody,
  changesNoteProblem,
  CONTENT_IMAGE_BRIEF_MAX,
  CONTENT_MAX_POSTS,
  CONTENT_MIN_CORE,
  CONTENT_NOTE_MAX,
  CONTENT_PATHS,
  CONTENT_POST_MAX,
  CONTENT_URL_MAX,
  contentDetailQuery,
  contentImagePath,
  contentKeys,
  copyText,
  countText,
  imageBody,
  planBody,
  planDayProblem,
  plannedDayLabel,
  postToday,
  sizeText,
  xIntentUrl,
  type ContentSummary,
  type PostMetrics,
  currentVersionOf,
  decideBody,
  draftFrom,
  editBody,
  editProblem,
  isFollow,
  isStale,
  kindLabel,
  lengthFails,
  mindNodeHref,
  postLength,
  previousVersion,
  productionHref,
  publishBody,
  publishUrlProblem,
  safeLink,
  sourceLabel,
  STALE_NOTE,
  statusLabel,
  statusTone,
  versionDiffText,
  versionMax,
  type ContentChecks,
  type ContentDecision,
  type ContentDetail,
  type ContentDraft,
  type ContentEvent,
  type ContentPublication,
  type ContentVersion,
} from '../lib/content';
import { isRouteUnsupported } from '../lib/core-support';
import { fitImage } from '../lib/image-fit';
import { useNow } from '../lib/shell-data';
import { shortDateTime } from '../lib/mind';
import { createdSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { reviewPhase } from '../lib/productions';
import { useAdminRequest } from './admin-requests';
import { FileDiffView } from './diff-view';
import { IconExternal } from './icons';
import { costText } from './kit/cost';
import { Collapsible, CopyButton } from './kit/details-block';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * One content item: its pitch and where it came from (a link into the Mind page), the approved
 * text ready to post (copy, image brief, record the URL), its versions with the checks and the
 * changes between them, its cost and history, and the owner's moves as the detail's `allowed`
 * names them. Every text is the model's or the owner's: rendered as React text only; a link is a
 * link only when it is http(s).
 */

/** A local date and time with the exact time on hover. */
function LocalTime({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={iso} className="tabular-nums">
      {shortDateTime(iso)}
    </time>
  );
}

/** A status as a badge (a follow candidate's in its own words). */
export function ContentStatusBadge({ status, kind }: { status: string; kind?: string }) {
  return <StatusBadge tone={statusTone(status)} label={statusLabel(status, kind)} />;
}

/** The http(s) link of a follow candidate's profile, or null. */
function profileHref(url: string | null | undefined): string | null {
  return url === null || url === undefined ? null : safeLink(url);
}

/** A follow candidate's profile: the link that opens it on X, to follow it there. */
export function FollowLink({ url }: { url: string | null | undefined }) {
  const href = profileHref(url);
  if (href === null) return <p className="y-m">No profile link came with it.</p>;
  return (
    <p className="y-m flex flex-wrap items-center gap-2">
      <span>Profile on X:</span>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-mono text-[12px] break-all text-brand-fg hover:text-fg"
      >
        {href}
      </a>
    </p>
  );
}

/** "Open on X": the candidate's profile in a new tab, to follow it there. */
function OpenOnX({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="y-btn" data-size="sm">
      <IconExternal className="size-4" />
      Open on X
    </a>
  );
}

/**
 * The owner's answer to a follow candidate: "I followed it", the profile on X to follow it there,
 * later or not for me.
 */
export function FollowDecision({
  id,
  allowed,
  url,
}: {
  id: string;
  allowed: readonly string[];
  /** The profile (its "Open on X" button sits with the answers). */
  url?: string | null | undefined;
}) {
  const req = useContentRequest();
  const can = (m: string): boolean => allowed.includes(m);
  const href = profileHref(url);
  if (!['accept', 'defer', 'reject'].some(can)) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="y-acts">
        {can('accept') && (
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
            I followed it
          </button>
        )}
        {href !== null && <OpenOnX href={href} />}
        {can('defer') && (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            disabled={req.busy}
            onClick={() => {
              req.send(CONTENT_PATHS.decide, decideBody(id, 'defer'));
            }}
          >
            Later
          </button>
        )}
        {can('reject') && (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            disabled={req.busy}
            onClick={() => {
              req.send(CONTENT_PATHS.decide, decideBody(id, 'reject'));
            }}
          >
            Not for me
          </button>
        )}
      </div>
      <ContentRequestStatus req={req} />
    </div>
  );
}

/** A URL: an external link when it is http(s), text otherwise. */
function ExternalUrl({ url }: { url: string }) {
  const href = safeLink(url);
  if (href === null) return <span className="font-mono text-[11.5px] break-all">{url}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-mono text-[11.5px] break-all text-brand-fg underline"
    >
      {url}
    </a>
  );
}

/** A request filed about one item, followed to root's answer. */
interface Filed {
  requestId: string;
}

/**
 * Files content requests and follows the latest one: once root answered, the item's detail and
 * the board are read again (so a `stale` refusal shows the item as it is now).
 */
export function useContentRequest() {
  const auth = useAuth();
  const qc = useQueryClient();
  const [filed, setFiled] = useState<Filed | null>(null);
  const request = useAdminRequest(filed?.requestId ?? null);
  const mutation = useMutation({
    mutationFn: (v: { path: string; body: unknown }) =>
      postJson(v.path, v.body, createdSchema, auth.csrfToken).then(({ id }) => ({
        requestId: id,
      })),
    onSuccess: (f) => {
      setFiled(f);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const phase = reviewPhase({
    sending: mutation.isPending,
    filed: filed !== null,
    request: request.data,
  });
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (filed === null || (phase !== 'done' && phase !== 'refused')) return;
    if (handled.current === filed.requestId) return;
    handled.current = filed.requestId;
    void qc.invalidateQueries({ queryKey: contentKeys.all });
  }, [phase, filed, qc]);
  return {
    send: (path: string, body: unknown, onSent?: () => void) => {
      mutation.mutate({ path, body }, onSent === undefined ? {} : { onSuccess: onSent });
    },
    mutation,
    filed,
    request,
    phase,
    busy: phase === 'sending' || phase === 'waiting',
    stale: phase === 'refused' && isStale(request.data),
  };
}
export type ContentRequest = ReturnType<typeof useContentRequest>;

/** The status line of the latest request, and why nothing happened after a stale refusal. */
export function ContentRequestStatus({ req }: { req: ContentRequest }) {
  return (
    <>
      {req.mutation.isError && <ErrorState error={req.mutation.error} />}
      {req.filed !== null &&
        (req.request.isError ? (
          <ErrorState error={req.request.error} onRetry={() => void req.request.refetch()} />
        ) : req.request.data === undefined ? (
          <SendingBanner />
        ) : (
          <RequestStatusBanner request={req.request.data} />
        ))}
      {req.phase === 'sending' && req.filed === null && <SendingBanner />}
      {req.stale && (
        <p
          className="rounded-lg border border-warn/50 bg-warn/10 px-3 py-2 text-[12.5px]"
          role="note"
        >
          {STALE_NOTE}
        </p>
      )}
    </>
  );
}

/** A small character counter: `n / max`, in red past the limit. */
export function LengthCounter({ text, max }: { text: string; max: number }) {
  const n = postLength(text);
  return (
    <span
      className={`tabular-nums ${n > max ? 'font-semibold text-bad-fg' : 'text-muted'}`}
      data-over={n > max ? 'true' : undefined}
    >
      {String(n)} / {String(max)}
    </span>
  );
}

/**
 * The posts of a version, in her voice: one block each with its character count, a thread's posts
 * with a visible separator between. `foot` adds to the last block's line (checks, where it came
 * from).
 */
export function PostsView({
  posts,
  max,
  foot,
}: {
  posts: readonly { text: string }[];
  max: number;
  foot?: ReactNode;
}) {
  return (
    <ol className="flex flex-col" aria-label="Text">
      {posts.map((p, i) => (
        <li key={i} className="flex flex-col">
          {i > 0 && (
            <span
              className="my-1 max-w-[78ch] text-center text-[11px] text-muted"
              aria-hidden="true"
            >
              ---
            </span>
          )}
          <div className="y-voice">
            <p>{p.text}</p>
            <span className="y-voice-foot">
              <LengthCounter text={p.text} max={max} />
              {posts.length > 1 && (
                <span>
                  post {String(i + 1)} of {String(posts.length)}
                </span>
              )}
              {i === posts.length - 1 && foot}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The checks of a version as badges: filter (hits by category), private guard, length. */
export function CheckBadges({
  checks,
  posts,
}: {
  checks: ContentChecks | null;
  posts: readonly { text: string }[];
}) {
  if (checks === null)
    return <p className="text-[12px] text-muted">The checks have not run on this version yet.</p>;
  const tooLong = lengthFails({ checks, posts });
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12px]" aria-label="Checks">
      {checks.filter.ok && !checks.filter.unchecked ? (
        <StatusBadge tone="ok" label="filters passed" />
      ) : checks.filter.hits.length === 0 && !checks.filter.ok ? (
        <StatusBadge tone="bad" label="filters failed" />
      ) : null}
      {checks.filter.hits.map((h, i) => (
        <StatusBadge
          key={`${h.layer}-${h.category}-${String(i)}`}
          tone="bad"
          label={`filter: ${h.category}`}
          title={`Layer: ${h.layer}`}
        />
      ))}
      {checks.filter.unchecked && <StatusBadge tone="warn" label="some filters could not run" />}
      <StatusBadge
        tone={checks.privateGuard.ok ? 'ok' : 'bad'}
        label={checks.privateGuard.ok ? 'nothing private' : 'private details found'}
      />
      <StatusBadge
        tone={tooLong ? 'bad' : 'ok'}
        label={tooLong ? `too long for X (max ${String(checks.length.max)})` : 'length ok'}
      />
    </div>
  );
}

/** The approved text, ready to post: copy it (a thread with separators, or post by post), the image brief. */
export function ReadyToPost({ detail }: { detail: ContentDetail }) {
  const approval = activeApproval(detail.approvals);
  const version =
    approval === null ? null : (detail.versions.find((v) => v.id === approval.versionId) ?? null);
  if (approval === null || version === null)
    return <p className="text-[12.5px] text-muted">No approved version to post.</p>;
  const text = copyText(version.posts);
  return (
    <div className="flex flex-col gap-2" aria-label="Ready to post">
      <PostOnX
        posts={version.posts}
        item={detail.item}
        replyTo={version.targetUrl}
        showRest={false}
      />
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton
          text={text}
          label={version.posts.length > 1 ? 'Copy the thread' : 'Copy the text'}
        />
        {version.posts.length > 1 &&
          version.posts.map((p, i) => (
            <CopyButton key={i} text={p.text} label={`Copy post ${String(i + 1)}`} />
          ))}
        <span className="text-[12px] text-muted">
          approved v{String(version.n)} · <LocalTime iso={approval.at} />
        </span>
      </div>
      {version.targetUrl !== null && (
        <p className="text-[12.5px]">
          <span className="label mr-1.5">Reply to</span>
          <ExternalUrl url={version.targetUrl} />
        </p>
      )}
      {version.imageBrief !== null && (
        <p className="rounded-lg border border-line px-3 py-2 text-[12.5px] break-words whitespace-pre-wrap">
          <span className="label mr-1.5">Image to render</span>
          {version.imageBrief}
        </p>
      )}
      {detail.allowed.includes('publish') && (
        <RecordUrlForm itemId={detail.item.id} approvalId={approval.id} />
      )}
    </div>
  );
}

/**
 * "Post on X": X's compose page in a new tab with the first post filled in; for a thread, the
 * rest to copy as replies to it; the attached picture to download and add on X. Then the link is
 * recorded as before.
 */
export function PostOnX({
  posts,
  item,
  showRest = true,
  replyTo = null,
  children,
}: {
  posts: readonly { text: string }[];
  /** The post a reply answers (its link). */
  replyTo?: string | null;
  item: Pick<ContentSummary, 'id' | 'image'>;
  /** List the rest of a thread with copy buttons (off where they are copied post by post already). */
  showRest?: boolean;
  /** More buttons for the same row (record the link, copy the text). */
  children?: ReactNode;
}) {
  const first = posts[0];
  if (first === undefined) return null;
  const image = item.image ?? null;
  return (
    <div className="flex flex-col gap-1.5" aria-label="Post on X">
      <div className="y-acts">
        <a
          href={xIntentUrl(first.text, replyTo)}
          target="_blank"
          rel="noopener noreferrer"
          className="y-btn"
          data-size="sm"
          data-variant="primary"
        >
          Post on X
        </a>
        {image !== null && (
          <a
            href={contentImagePath(item.id)}
            download={`picture-${item.id}.${image.mime === 'image/jpeg' ? 'jpg' : image.mime.replace('image/', '')}`}
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
          >
            Download the picture
          </a>
        )}
        {children}
      </div>
      <p className="y-d">
        {posts.length > 1
          ? `Opens X with post 1 filled in. Post it, then reply to it with posts 2 to ${String(posts.length)} (copy them below).`
          : 'Opens X with the text filled in.'}
        {image !== null && ' Add the picture on X before you post.'} Then record the link here.
      </p>
      {showRest && posts.length > 1 && (
        <ol className="flex flex-col gap-1" aria-label="The rest of the thread">
          {posts.slice(1).map((p, i) => (
            <li key={i} className="flex items-start gap-2 rounded-lg border border-line px-3 py-2">
              <p className="min-w-0 flex-1 text-[12.5px] break-words whitespace-pre-wrap">
                {p.text}
              </p>
              <CopyButton text={p.text} label={`Copy post ${String(i + 2)}`} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The public numbers of a post on X (likes, views, replies), or nothing before they are read. */
export function MetricsLine({ metrics }: { metrics: PostMetrics | null | undefined }) {
  if (metrics === undefined || metrics === null) return null;
  if (metrics.status === 'gone')
    return <span className="text-[12px] text-muted">not on X any more</span>;
  return (
    <span
      className="flex flex-wrap items-center gap-x-2.5 text-[12px] text-muted tabular-nums"
      aria-label="Numbers on X"
      title={`Read from X ${shortDateTime(metrics.fetchedAt)}`}
    >
      <span>
        <span className="font-medium text-fg">{countText(metrics.likes)}</span> likes
      </span>
      {metrics.impressions !== null && (
        <span>
          <span className="font-medium text-fg">{countText(metrics.impressions)}</span> views
        </span>
      )}
      <span>
        <span className="font-medium text-fg">{countText(metrics.replies)}</span> replies
      </span>
    </span>
  );
}

/** "post today" on an approved item planned for today or earlier; the planned day otherwise. */
export function PlannedMark({
  item,
  now,
}: {
  item: Pick<ContentSummary, 'status' | 'plannedFor'>;
  now: number;
}) {
  const day = item.plannedFor ?? null;
  if (day === null) return null;
  if (postToday(item, now))
    return (
      <span className="y-badge" data-tone="warn" title={`Planned for ${plannedDayLabel(day)}`}>
        post today
      </span>
    );
  return <span className="text-[12px] text-muted">planned {plannedDayLabel(day)}</span>;
}

/**
 * The day the owner plans to post it (`content_plan`): a date, Save, and Clear. Only while the
 * detail's `allowed` names `plan` (an older core never does).
 */
export function PlanForm({ item, canPlan }: { item: ContentSummary; canPlan: boolean }) {
  const req = useContentRequest();
  const inputId = useId();
  const planned = item.plannedFor ?? null;
  const [day, setDay] = useState(planned ?? '');
  const problem = planDayProblem(day);
  if (!canPlan && planned === null) return null;
  return (
    <form
      className="flex flex-col gap-1.5"
      aria-label="Plan the day"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem === null) req.send(CONTENT_PATHS.plan, planBody(item.id, day));
      }}
    >
      <ContentRequestStatus req={req} />
      <label htmlFor={inputId} className="text-[12.5px] font-medium">
        Post it on
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          type="date"
          value={day}
          disabled={!canPlan}
          onChange={(e) => {
            setDay(e.target.value);
          }}
          className="y-control text-[13px]"
        />
        {canPlan && (
          <button
            type="submit"
            className="y-btn"
            data-size="sm"
            data-variant="primary"
            disabled={req.busy || problem !== null || day === planned}
          >
            {planned === null ? 'Plan' : 'Move'}
          </button>
        )}
        {planned !== null && (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            disabled={req.busy}
            onClick={() => {
              req.send(CONTENT_PATHS.plan, planBody(item.id, null), () => {
                setDay('');
              });
            }}
          >
            Clear
          </button>
        )}
      </div>
      <span className="text-[12px] text-muted">
        Your own note: Ready to post goes by this day. It changes nothing for her.
      </span>
    </form>
  );
}

/**
 * The picture the owner made for the item (`content_image`): shown when there is one; a file
 * picker (PNG, JPEG or WebP; a bigger one is made smaller to fit) and Remove while the detail's
 * `allowed` names `image`.
 */
export function ItemPicture({ item, canAttach }: { item: ContentSummary; canAttach: boolean }) {
  const req = useContentRequest();
  const inputId = useId();
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const image = item.image ?? null;
  if (!canAttach && image === null) return null;
  return (
    <div className="flex flex-col gap-1.5" aria-label="Picture">
      <ContentRequestStatus req={req} />
      <span className="text-[12.5px] font-medium">Picture</span>
      {image !== null ? (
        <figure className="flex flex-col gap-1">
          <img
            key={image.sha256}
            src={contentImagePath(item.id)}
            alt={`The picture for ${item.title === '' ? 'this item' : item.title}`}
            className="max-h-64 w-auto max-w-full self-start rounded-lg border border-line object-contain"
            loading="lazy"
          />
          <figcaption className="text-[12px] text-muted">
            {image.mime.replace('image/', '').toUpperCase()} · {sizeText(image.size)} · attached{' '}
            <LocalTime iso={image.attachedAt} />
          </figcaption>
        </figure>
      ) : (
        <p className="text-[12px] text-muted">No picture attached.</p>
      )}
      {canAttach && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className="y-btn" data-size="sm">
            {image === null ? 'Attach a picture' : 'Replace the picture'}
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={req.busy || preparing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file === undefined) return;
              setProblem(null);
              setNote(null);
              setPreparing(true);
              fitImage(file)
                .then((img) => {
                  if (img.resized)
                    setNote(
                      `Made smaller to fit: ${sizeText(img.bytes)}. Post your own file on X.`,
                    );
                  req.send(
                    CONTENT_PATHS.image,
                    imageBody(item.id, { mime: img.mime, data: img.data }),
                  );
                })
                .catch((err: unknown) => {
                  setProblem(err instanceof Error ? err.message : 'The picture could not be read.');
                })
                .finally(() => {
                  setPreparing(false);
                });
            }}
          />
          {image !== null && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="ghost"
              disabled={req.busy || preparing}
              onClick={() => {
                req.send(CONTENT_PATHS.image, imageBody(item.id, null));
              }}
            >
              Remove
            </button>
          )}
          {preparing && <span className="text-[12px] text-muted">Reading the picture…</span>}
        </div>
      )}
      {note !== null && <span className="text-[12px] text-muted">{note}</span>}
      {problem !== null && (
        <span className="text-[12px] text-bad-fg" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}

/** The ready-to-post block of an item on the board (it reads the item's detail). */
export function ReadyToPostLoader({ id }: { id: string }) {
  const q = useQuery(contentDetailQuery(id));
  if (q.isPending) return <div className="y-skeleton h-10 w-full" aria-label="Loading the text" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <ReadyToPost detail={q.data} />;
}

/**
 * Record where the owner posted the approved text (`content_publish`): only an https link on
 * x.com or twitter.com; anything else is refused here, before it is sent.
 */
export function RecordUrlForm({ itemId, approvalId }: { itemId: string; approvalId: string }) {
  const req = useContentRequest();
  const inputId = useId();
  const [url, setUrl] = useState('');
  const [tried, setTried] = useState(false);
  const problem = publishUrlProblem(url);
  return (
    <form
      className="flex flex-col gap-1.5"
      aria-label="Record the post"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (problem !== null) return;
        req.send(CONTENT_PATHS.publish, publishBody(itemId, approvalId, url), () => {
          setUrl('');
          setTried(false);
        });
      }}
    >
      <ContentRequestStatus req={req} />
      <label htmlFor={inputId} className="text-[12.5px] font-medium">
        Posted it? The link of your post on X
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          type="url"
          inputMode="url"
          maxLength={CONTENT_URL_MAX}
          placeholder="https://x.com/…/status/…"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
          }}
          className="y-control min-w-0 flex-1 text-[13px]"
          autoComplete="off"
        />
        <button
          type="submit"
          className="y-btn"
          data-size="sm"
          data-variant="primary"
          disabled={req.busy}
        >
          Record
        </button>
      </div>
      {(tried || url !== '') && problem !== null && (
        <span className="text-[12px] text-bad-fg" role="alert">
          {problem}
        </span>
      )}
    </form>
  );
}

/** Where the item is out there: each publication with its link. */
function Publications({ items }: { items: readonly ContentPublication[] }) {
  if (items.length === 0) return null;
  return (
    <section className="y-sec" aria-label="Out there">
      <h3 className="y-h2">Out there</h3>
      <ul className="flex flex-col gap-1">
        {items.map((p) => (
          <li key={`${p.platform}-${p.url}`} className="flex flex-wrap items-center gap-2">
            <span className="y-badge" data-tone="ok">
              {p.platform === 'x' ? 'X' : p.platform}
            </span>
            <ExternalUrl url={p.url} />
            <span className="text-[12px] text-muted">
              <LocalTime iso={p.at} />
            </span>
            <MetricsLine metrics={p.metrics} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The history, newest first: when, who, what moved and why. */
export function ContentEvents({ events }: { events: readonly ContentEvent[] }) {
  if (events.length === 0) return <p className="text-[12.5px] text-muted">No changes yet.</p>;
  const sorted = [...events].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts) || b.id - a.id);
  return (
    <ol className="flex flex-col" aria-label="History">
      {sorted.map((e) => (
        <li
          key={e.id}
          className="grid grid-cols-[104px_minmax(0,1fr)] gap-3 py-1.5 text-[13px] max-md:grid-cols-[86px_minmax(0,1fr)]"
        >
          <span className="text-subtle">
            <LocalTime iso={e.ts} />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <span className="y-badge" data-tone="quiet">
                {e.actor === 'yuki' ? 'her' : e.actor === 'owner' ? 'you' : e.actor}
              </span>
              <span>
                {e.type === 'status' && e.to !== null
                  ? `${e.from === null ? '' : `${statusLabel(e.from)} → `}${statusLabel(e.to)}`
                  : e.type.replaceAll('_', ' ')}
              </span>
            </span>
            {e.reason !== null && e.reason !== '' && (
              <span className="break-words whitespace-pre-wrap text-muted">{e.reason}</span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The editor of a new version: the posts with a live counter each, the reply target, the image brief. */
function ContentEditor({
  kind,
  base,
  busy,
  onCancel,
  onSave,
}: {
  kind: string;
  base: ContentVersion;
  busy: boolean;
  onCancel: () => void;
  onSave: (d: ContentDraft) => void;
}) {
  const [draft, setDraft] = useState<ContentDraft>(() => draftFrom(base));
  const max = versionMax(base);
  const problem = editProblem(draft);
  const multi = kind === 'thread' || draft.posts.length > 1;
  const setPost = (i: number, text: string): void => {
    setDraft((d) => ({ ...d, posts: d.posts.map((p, j) => (j === i ? text : p)) }));
  };
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-line p-3"
      aria-label="Edit the text"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem === null) onSave(draft);
      }}
    >
      <p className="text-[12px] text-muted">
        Your text becomes a new version on top of v{String(base.n)}; the core checks it again and it
        waits for your approval.
      </p>
      {draft.posts.map((p, i) => (
        <div key={i} className="flex flex-col gap-1">
          {i > 0 && (
            <span className="text-center text-[11px] text-muted" aria-hidden="true">
              ---
            </span>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium">
              {multi ? `Post ${String(i + 1)}` : 'Text'}
            </span>
            <textarea
              rows={4}
              maxLength={CONTENT_POST_MAX}
              value={p}
              onChange={(e) => {
                setPost(i, e.target.value);
              }}
              className="y-control w-full resize-y py-1.5 text-[13px]"
            />
          </label>
          <span className="flex items-center gap-2 text-[12px]">
            <LengthCounter text={p} max={max} />
            {postLength(p) > max && (
              <span className="text-bad-fg">longer than X allows: approving will be blocked</span>
            )}
            {multi && draft.posts.length > 1 && (
              <button
                type="button"
                className="y-btn ml-auto"
                data-size="sm"
                data-variant="ghost"
                onClick={() => {
                  setDraft((d) => ({ ...d, posts: d.posts.filter((_, j) => j !== i) }));
                }}
              >
                Remove post {String(i + 1)}
              </button>
            )}
          </span>
        </div>
      ))}
      {multi && draft.posts.length < CONTENT_MAX_POSTS && (
        <div>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            onClick={() => {
              setDraft((d) => ({ ...d, posts: [...d.posts, ''] }));
            }}
          >
            Add a post
          </button>
        </div>
      )}
      {(kind === 'reply' || base.targetUrl !== null) && (
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">Reply to (link of the post)</span>
          <input
            type="url"
            maxLength={CONTENT_URL_MAX}
            value={draft.targetUrl}
            onChange={(e) => {
              setDraft((d) => ({ ...d, targetUrl: e.target.value }));
            }}
            className="y-control w-full text-[13px]"
            autoComplete="off"
          />
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-[12px] font-medium">Image to render (optional)</span>
        <textarea
          rows={2}
          maxLength={CONTENT_IMAGE_BRIEF_MAX}
          value={draft.imageBrief}
          onChange={(e) => {
            setDraft((d) => ({ ...d, imageBrief: e.target.value }));
          }}
          className="y-control w-full resize-y py-1.5 text-[13px]"
          placeholder="What picture to make for it (VRM or chibi)."
        />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {problem !== null && <span className="text-bad-fg">{problem}</span>}
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="y-btn"
            data-size="sm"
            data-variant="primary"
            disabled={busy || problem !== null}
          >
            Save as a new version
          </button>
        </span>
      </div>
    </form>
  );
}

type Mode = 'none' | 'changes' | 'reject' | 'withdraw' | 'edit';

/**
 * The owner's moves, as the detail's `allowed` names them: Accept and Defer (an idea), Approve
 * (exactly the displayed version's id and hash; only the current version, never when the length
 * check fails; a private version warns that approving makes it public), Ask for changes (a note
 * is required), Edit (a new version against the current one), Withdraw (the approval) and Reject
 * (asks to confirm). Recording the URL lives in the ready-to-post block.
 */
export function ContentActions({
  detail,
  displayed,
}: {
  detail: ContentDetail;
  displayed: ContentVersion | null;
}) {
  const req = useContentRequest();
  const noteId = useId();
  const [mode, setMode] = useState<Mode>('none');
  const [note, setNote] = useState('');
  const { item, allowed } = detail;
  const can = (m: string): boolean => allowed.includes(m);
  const current = currentVersionOf(item, detail.versions);
  const isCurrent = displayed !== null && displayed.id === current?.id;
  const tooLong = displayed !== null && lengthFails(displayed);
  const decide = (decision: ContentDecision, withNote = ''): void => {
    req.send(CONTENT_PATHS.decide, decideBody(item.id, decision, withNote), () => {
      setMode('none');
      setNote('');
    });
  };
  const notePro = changesNoteProblem(note);
  const busy = req.busy;
  const anyMove = ['accept', 'defer', 'approve', 'changes', 'edit', 'withdraw', 'reject'].some(can);

  return (
    <section
      className="y-df flex-col items-stretch"
      data-sticky={mode === 'none' ? 'true' : undefined}
      aria-label="Decide"
    >
      <ContentRequestStatus req={req} />
      {can('approve') && displayed?.label === 'private' && (
        <p
          className="rounded-lg border border-warn/50 bg-warn/10 px-3 py-2 text-[12.5px]"
          role="note"
        >
          This version was written from private context: approving makes this text public.
        </p>
      )}
      {can('approve') && !isCurrent && displayed !== null && (
        <p className="text-[12px] text-muted">
          Only the current version can be approved; you are looking at v{String(displayed.n)}.
        </p>
      )}
      {can('approve') && isCurrent && tooLong && (
        <p className="text-[12px] text-bad-fg">
          A post is longer than X allows: edit it or ask for changes before approving.
        </p>
      )}
      {!anyMove ? (
        <p className="y-m">Nothing for you to decide in this state.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {can('accept') && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="primary"
              disabled={busy}
              onClick={() => {
                decide('accept');
              }}
            >
              Accept: draft it
            </button>
          )}
          {can('defer') && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              disabled={busy}
              onClick={() => {
                decide('defer');
              }}
            >
              Defer
            </button>
          )}
          {can('approve') && displayed !== null && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="primary"
              disabled={busy || !isCurrent || tooLong}
              onClick={() => {
                req.send(CONTENT_PATHS.approve, approveBody(item.id, displayed));
              }}
            >
              Approve v{String(displayed.n)}
            </button>
          )}
          {can('changes') && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              aria-expanded={mode === 'changes'}
              disabled={busy}
              onClick={() => {
                setMode(mode === 'changes' ? 'none' : 'changes');
              }}
            >
              Ask for changes
            </button>
          )}
          {can('edit') && current !== null && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              aria-expanded={mode === 'edit'}
              disabled={busy}
              onClick={() => {
                setMode(mode === 'edit' ? 'none' : 'edit');
              }}
            >
              Edit
            </button>
          )}
          {can('withdraw') && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              disabled={busy}
              onClick={() => {
                setMode('withdraw');
              }}
            >
              Withdraw approval
            </button>
          )}
          {can('reject') && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="danger"
              disabled={busy}
              onClick={() => {
                setMode('reject');
              }}
            >
              Reject
            </button>
          )}
          {can('approve') && <span className="y-d">Approving does not post it.</span>}
        </div>
      )}
      {mode === 'changes' && can('changes') && (
        <form
          className="flex flex-col gap-1.5"
          aria-label="Ask for changes"
          onSubmit={(e) => {
            e.preventDefault();
            if (notePro === null) decide('changes', note);
          }}
        >
          <label htmlFor={noteId} className="text-[12.5px] font-medium">
            What should she change?
          </label>
          <textarea
            id={noteId}
            rows={3}
            maxLength={CONTENT_NOTE_MAX}
            required
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
            className="y-control w-full resize-y py-1.5 text-[13px]"
            placeholder="Her next version gets this as your instruction."
          />
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span className="tabular-nums">
              {String(note.length)} / {String(CONTENT_NOTE_MAX)}
            </span>
            {note !== '' && notePro !== null && <span className="text-bad-fg">{notePro}</span>}
            <span className="ml-auto flex gap-2">
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                data-variant="ghost"
                onClick={() => {
                  setMode('none');
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="y-btn"
                data-size="sm"
                data-variant="primary"
                disabled={busy || notePro !== null}
              >
                Send the changes
              </button>
            </span>
          </div>
        </form>
      )}
      {mode === 'edit' && can('edit') && current !== null && (
        <ContentEditor
          key={current.id}
          kind={item.kind}
          base={current}
          busy={busy}
          onCancel={() => {
            setMode('none');
          }}
          onSave={(d) => {
            req.send(CONTENT_PATHS.edit, editBody(item.id, current.id, d), () => {
              setMode('none');
            });
          }}
        />
      )}
      {(mode === 'reject' || mode === 'withdraw') && can(mode) && (
        <div
          className="y-acts"
          role="group"
          aria-label={mode === 'reject' ? 'Confirm rejecting' : 'Confirm withdrawing'}
        >
          <span className="y-m">
            {mode === 'reject'
              ? 'She drops this for good and cannot bring it back.'
              : 'Withdraw your approval? The item waits for your review again.'}
          </span>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant={mode === 'reject' ? 'danger-fill' : 'primary'}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              decide(mode);
            }}
          >
            {mode === 'reject' ? 'Reject for good' : 'Withdraw'}
          </button>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            onClick={() => {
              setMode('none');
            }}
          >
            {mode === 'reject' ? 'Keep it' : 'Cancel'}
          </button>
        </div>
      )}
    </section>
  );
}

/** The displayed version's text with its checks, the reply target and the image to render. */
function VersionText({ displayed }: { displayed: ContentVersion | null }) {
  if (displayed === null)
    return <p className="text-[12.5px] text-muted">She has not written a version yet.</p>;
  return (
    <div className="flex flex-col gap-2.5">
      <PostsView posts={displayed.posts} max={versionMax(displayed)} />
      <CheckBadges checks={displayed.checks} posts={displayed.posts} />
      {displayed.targetUrl !== null && (
        <p className="text-[12.5px]">
          <span className="label mr-1.5">Reply to</span>
          <ExternalUrl url={displayed.targetUrl} />
        </p>
      )}
      {displayed.imageBrief !== null && (
        <p className="text-[12.5px] break-words whitespace-pre-wrap">
          <span className="label mr-1.5">Image</span>
          {displayed.imageBrief}
        </p>
      )}
    </div>
  );
}

/**
 * The versions (for Details): the picker, who wrote the displayed one and when, its run, the
 * changes against the one before, and the hash an approval binds.
 */
function VersionMeta({
  detail,
  onPick,
  displayed,
}: {
  detail: ContentDetail;
  onPick: (n: number) => void;
  displayed: ContentVersion | null;
}) {
  const [showDiff, setShowDiff] = useState(false);
  const current = currentVersionOf(detail.item, detail.versions);
  const approval = activeApproval(detail.approvals);
  if (displayed === null || current === null)
    return <p className="text-[12.5px] text-muted">No versions yet.</p>;
  const prev = previousVersion(detail.versions, displayed.n);
  const ordered = [...detail.versions].sort((a, b) => b.n - a.n);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <label className="flex items-center gap-1.5">
          <span className="text-muted">Version</span>
          <select
            className="y-control"
            value={String(displayed.n)}
            onChange={(e) => {
              onPick(Number(e.target.value));
            }}
          >
            {ordered.map((v) => (
              <option key={v.id} value={String(v.n)}>
                {`v${String(v.n)}${v.id === current.id ? ' (current)' : ''}${approval?.versionId === v.id ? ' (approved)' : ''}`}
              </option>
            ))}
          </select>
        </label>
        <span className="text-muted">
          {displayed.author === 'owner' ? 'yours' : 'hers'} ·{' '}
          <LocalTime iso={displayed.createdAt} />
        </span>
        {displayed.label === 'private' && (
          <span className="y-badge" data-tone="warn" title="Written from private context">
            private
          </span>
        )}
        {displayed.runId !== null && (
          <Link
            to={`/runs/${encodeURIComponent(displayed.runId)}`}
            className="text-brand-fg hover:underline"
          >
            run
          </Link>
        )}
        {prev !== null && (
          <button
            type="button"
            className="y-btn ml-auto"
            data-size="sm"
            aria-expanded={showDiff}
            onClick={() => {
              setShowDiff(!showDiff);
            }}
          >
            {showDiff ? 'Hide changes' : `Changes since v${String(prev.n)}`}
          </button>
        )}
      </div>
      {showDiff && prev !== null && (
        <FileDiffView
          name="Text"
          before={versionDiffText(prev)}
          after={versionDiffText(displayed)}
          defaultLayout="inline"
          labels={{ before: `v${String(prev.n)}`, after: `v${String(displayed.n)}` }}
        />
      )}
      <p className="font-mono text-[11px] break-all text-subtle" title="The hash an approval binds">
        {displayed.hash}
      </p>
    </div>
  );
}

/** One item as rendered from its detail (the drawer's head, body and foot; tests render it directly). */
export function ContentItemView({ detail }: { detail: ContentDetail }) {
  const { item } = detail;
  const now = useNow(60_000);
  const [picked, setPicked] = useState<number | null>(null);
  const current = currentVersionOf(item, detail.versions);
  // A picked version that is gone (or none picked) shows the current one.
  const displayed = detail.versions.find((v) => v.n === picked) ?? current;
  const follow = isFollow(item);
  useNameCrumb(item.title === '' ? undefined : item.title);
  return (
    <article className="flex min-h-full flex-col" aria-label={`Content ${item.title}`}>
      <header className="y-dh pr-[104px] max-md:pr-[100px]">
        <div>
          <h2 className="y-h1 text-[18px] break-words">
            {item.title === '' ? '(untitled)' : item.title}
          </h2>
          <div className="y-line">
            {item.attention && (
              <span className="y-badge" data-tone="warn">
                new
              </span>
            )}
            <ContentStatusBadge status={item.status} kind={item.kind} />
            {item.label === 'private' && (
              <span className="y-badge" data-tone="warn">
                private
              </span>
            )}
            <span className="y-d">
              {kindLabel(item.kind)}
              {item.platforms.length > 0 &&
                ` for ${item.platforms.map((p) => (p === 'x' ? 'X' : p)).join(', ')}`}{' '}
              · from {sourceLabel(item.source.type)}
              {item.source.nodeId !== null && (
                <>
                  {' '}
                  <Link
                    to={mindNodeHref(item.source.nodeId)}
                    className="text-brand-fg hover:text-fg"
                  >
                    open in Mind
                  </Link>
                </>
              )}
            </span>
          </div>
          {item.productionId !== null && (
            <p className="y-m">
              <Link to={productionHref(item.productionId)} className="text-brand-fg hover:text-fg">
                Open the production
              </Link>{' '}
              (the video's script, checks and review)
            </p>
          )}
        </div>
      </header>

      <div className="y-db">
        {item.pitch !== '' && (
          <section
            className="y-sec"
            aria-label={follow ? 'Why she wants to follow it' : 'Her idea'}
          >
            <h3 className="y-h2">{follow ? 'Why she wants to follow it' : 'Her idea'}</h3>
            {follow ? (
              <div className="y-voice">{item.pitch}</div>
            ) : (
              <p className="y-said">{item.pitch}</p>
            )}
          </section>
        )}

        {follow && (
          <section className="y-sec" aria-label="Account to follow">
            <h3 className="y-h2">The account</h3>
            <FollowLink url={item.targetUrl} />
          </section>
        )}

        {!follow && item.status === 'approved' && (
          <section className="y-sec" aria-label="Ready to post">
            <h3 className="y-h2">
              Ready to post <PlannedMark item={item} now={now} />
            </h3>
            <ReadyToPost detail={detail} />
          </section>
        )}

        {!follow && (
          <section className="y-sec" aria-label="Text">
            <h3 className="y-h2">
              The exact text
              {displayed !== null && current !== null && displayed.id !== current.id && (
                <span className="y-h2-n">v{String(displayed.n)}, not the current</span>
              )}
            </h3>
            <VersionText displayed={displayed} />
          </section>
        )}

        {!follow &&
          (detail.allowed.includes('plan') ||
            detail.allowed.includes('image') ||
            (item.plannedFor ?? null) !== null ||
            (item.image ?? null) !== null) && (
            <section className="y-sec" aria-label="Posting">
              <h3 className="y-h2">Posting</h3>
              <PlanForm
                key={`plan-${item.plannedFor ?? ''}`}
                item={item}
                canPlan={detail.allowed.includes('plan')}
              />
              <ItemPicture item={item} canAttach={detail.allowed.includes('image')} />
            </section>
          )}

        {!follow && <Publications items={item.publications} />}

        <section className="y-sec" aria-label="Item history">
          <h3 className="y-h2">History</h3>
          <ContentEvents events={detail.events} />
        </section>

        <section aria-label="Details">
          <Collapsible
            title="Details"
            note={`${String(detail.versions.length)} versions · ${String(detail.events.length)} changes`}
          >
            <div className="flex flex-col gap-4">
              <section className="flex flex-col gap-2" aria-label="Versions">
                <h3 className="text-[13px] font-semibold">Versions</h3>
                <VersionMeta detail={detail} onPick={setPicked} displayed={displayed} />
              </section>
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
                <span className="tabular-nums" title="What drafting and checking it cost">
                  {costText(item.costUsd)}
                </span>
                <span>
                  created <LocalTime iso={item.createdAt} />
                </span>
              </p>
              {item.links.length > 0 && (
                <ul className="flex flex-wrap gap-1.5 text-[12px]" aria-label="Linked in her mind">
                  {item.links.map((l) => (
                    <li key={`${l.edge}-${l.nodeId}`}>
                      <Link
                        to={mindNodeHref(l.nodeId, l.type)}
                        className="y-badge hover:underline"
                        data-tone="quiet"
                        title={`${l.edge.replaceAll('_', ' ')} · ${l.type}`}
                      >
                        {l.title === '' ? l.type : l.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Collapsible>
        </section>
      </div>

      {follow ? (
        detail.allowed.some((m) => ['accept', 'defer', 'reject'].includes(m)) && (
          <section className="y-df" data-sticky="true" aria-label="Your answer">
            <FollowDecision id={item.id} allowed={detail.allowed} url={item.targetUrl} />
          </section>
        )
      ) : (
        <ContentActions key={item.id} detail={detail} displayed={displayed} />
      )}
    </article>
  );
}

/** One item's panel in the drawer. */
export function ContentPanel({ id }: { id: string }) {
  const q = useQuery(contentDetailQuery(id));
  // A 404 is either an older core or an item that is gone, so it says both.
  if (q.isError && isRouteUnsupported(q.error))
    return (
      <p className="y-m p-5 pr-[104px]">
        No such content item here. Content needs {CONTENT_MIN_CORE}.
      </p>
    );
  if (q.isPending)
    return (
      <div className="p-5 pr-[104px]">
        <div className="y-skeleton h-60 w-full" aria-label="Loading the item" />
      </div>
    );
  if (q.isError)
    return (
      <div className="p-5 pr-[104px]">
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  return <ContentItemView key={q.data.item.id} detail={q.data} />;
}

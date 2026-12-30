import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  CONTENT_MIN_CORE,
  CONTENT_NEW_KINDS,
  CONTENT_PATHS,
  CONTENT_PITCH_MAX,
  CONTENT_TITLE_MAX,
  contentKeys,
  countText,
  filterOptions,
  groupContent,
  isFollow,
  kindLabel,
  latestMetrics,
  newContentBody,
  newContentProblem,
  sourceLabel,
  type ContentFilters,
  type ContentList,
  type ContentNewKind,
  type ContentSummary,
} from '../lib/content';
import { createdSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { reviewPhase } from '../lib/productions';
import { useAdminRequest } from './admin-requests';
import { ItemTitle, NeedsYouRow, QuietRow } from './content-do-now';
import { IconCheck, IconContent, IconExternal } from './icons';
import { Select } from './kit/controls';
import { RelTime } from './kit/rel-time';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * The Content page's board: "Needs you" first (what to approve, post, follow or draft), then what
 * is in the works, what is out there and what is closed, each counted from the list's `counts`;
 * filters for kind and source; and the form for a new item of the owner's own. Every title and
 * pitch is the model's or the owner's: rendered as React text only.
 */

/** The note shown when the core is older than content. */
export function ContentNeedsNewerCore() {
  return (
    <section className="y-card p-4">
      <p className="text-[13px] text-muted">
        Content needs {CONTENT_MIN_CORE}. Update yuki-core to see her posts, threads and replies
        here.
      </p>
    </section>
  );
}

/** The kind and source filters (the options are the ones present in the list). */
export function ContentFilterBar({
  items,
  filters,
  onChange,
}: {
  items: readonly ContentSummary[];
  filters: ContentFilters;
  onChange: (f: ContentFilters) => void;
}) {
  const opts = filterOptions(items);
  return (
    <div
      className="flex flex-wrap items-center gap-2 max-md:w-full"
      role="group"
      aria-label="Filters"
    >
      <Select
        label="Kind"
        value={filters.kind}
        options={[
          { value: 'all', label: 'Every kind' },
          ...opts.kinds.map((k) => ({ value: k, label: kindLabel(k) })),
        ]}
        onChange={(kind) => {
          onChange({ ...filters, kind });
        }}
      />
      <Select
        label="Source"
        value={filters.source}
        options={[
          { value: 'all', label: 'Every source' },
          ...opts.sources.map((s) => ({ value: s, label: `from ${sourceLabel(s)}` })),
        ]}
        onChange={(source) => {
          onChange({ ...filters, source });
        }}
      />
    </div>
  );
}

/** The count of a group: the total, and how many show while a filter is set. */
function GroupCount({
  shown,
  count,
  filtered,
}: {
  shown: number;
  count: number;
  filtered: boolean;
}) {
  return (
    <span className="y-h2-n">
      {filtered ? `${String(shown)} of ${String(count)}` : String(count)}
    </span>
  );
}

/** An empty section's card: an icon, what it means and what comes next. */
function EmptyCard({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="y-card y-empty">
      <span className="text-subtle" aria-hidden="true">
        {icon}
      </span>
      <p className="y-t">{title}</p>
      <p className="y-m">{text}</p>
    </div>
  );
}

type Group = ReturnType<typeof groupContent>[number];

/** One part of "Needs you": a small heading and its rows. */
function NeedsYouPart({
  title,
  items,
  now,
  selectedId,
  onOpen,
}: {
  title: string;
  items: readonly ContentSummary[];
  now: number;
  selectedId: string | null;
  onOpen: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <>
      <h3 className="y-h3">{title}</h3>
      <div className="y-card">
        {items.map((i) => (
          <NeedsYouRow
            key={i.id}
            item={i}
            now={now}
            selected={selectedId === i.id}
            onOpen={onOpen}
          />
        ))}
      </div>
    </>
  );
}

/** The numbers of a post on X as table cells (a dash before they are read). */
function MetricCells({ item }: { item: ContentSummary }) {
  const m = latestMetrics(item);
  const cell = (label: string, v: number | null | undefined) => (
    <td className="y-num-c" data-l={label}>
      {m === null || v === null || v === undefined ? '–' : countText(v)}
    </td>
  );
  if (m?.status === 'gone')
    return (
      <td className="y-d" colSpan={4} data-l="On X">
        not on X any more
      </td>
    );
  return (
    <>
      {cell('Seen', m?.impressions)}
      {cell('Likes', m?.likes)}
      {cell('Reposts', m?.reposts)}
      {cell('Replies', m?.replies)}
    </>
  );
}

/** "Out there": the posts with their numbers on X, then the accounts you followed. */
function OutThere({
  group,
  filtered,
  now,
  selectedId,
  onOpen,
}: {
  group: Group;
  filtered: boolean;
  now: number;
  selectedId: string | null;
  onOpen: (id: string) => void;
}) {
  const posts = group.items.filter((i) => !isFollow(i));
  const follows = group.items.filter((i) => isFollow(i));
  return (
    <section className="y-sec" aria-label={group.title}>
      <h2 className="y-h2">
        {group.title}{' '}
        <GroupCount shown={group.items.length} count={group.count} filtered={filtered} />
      </h2>
      {group.items.length === 0 ? (
        <EmptyCard
          icon={<IconExternal className="size-[26px]" />}
          title="Nothing is posted yet"
          text="Posts and their numbers appear here after you record the link."
        />
      ) : (
        <>
          {posts.length > 0 && (
            <>
              <div className="y-card">
                <table className="y-tbl" data-stack="true">
                  <thead>
                    <tr>
                      <th scope="col" className="w-[40%]">
                        Posted
                      </th>
                      <th scope="col" className="w-[18%]">
                        When
                      </th>
                      <th scope="col" className="y-num-c w-[12%]">
                        Seen
                      </th>
                      <th scope="col" className="y-num-c w-[10%]">
                        Likes
                      </th>
                      <th scope="col" className="y-num-c w-[10%]">
                        Reposts
                      </th>
                      <th scope="col" className="y-num-c w-[10%]">
                        Replies
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {posts.map((i) => (
                      <tr
                        key={i.id}
                        aria-current={selectedId === i.id ? 'true' : undefined}
                        data-attention={i.attention ? 'true' : undefined}
                        className={selectedId === i.id ? '[&>*]:bg-selected' : ''}
                      >
                        <th scope="row">
                          <ItemTitle item={i} onOpen={onOpen} />
                        </th>
                        <td className="whitespace-nowrap">
                          <RelTime iso={i.publications[0]?.at ?? i.updatedAt} now={now} />
                        </td>
                        <MetricCells item={i} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="y-d">Numbers arrive a few hours after a post goes out.</p>
            </>
          )}
          {follows.length > 0 && (
            <div className="y-card">
              {follows.map((i) => (
                <QuietRow
                  key={i.id}
                  item={i}
                  now={now}
                  selected={selectedId === i.id}
                  onOpen={onOpen}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * The board, in the order the owner works through it: "Needs you" (texts to approve, posts ready
 * to go out, accounts she wants to follow, her ideas), what is in the works, what is out there
 * with its numbers, and what is closed, folded. Each count comes from the list's `counts`; the
 * kind and source filters narrow every list.
 */
export function ContentBoard({
  list,
  filters,
  now,
  selectedId,
  onOpen,
}: {
  list: ContentList;
  filters: ContentFilters;
  now: number;
  selectedId: string | null;
  onOpen: (id: string) => void;
}) {
  const groups = groupContent(list, filters);
  const group = (key: Group['key']): Group => {
    const g = groups.find((x) => x.key === key);
    if (g === undefined) throw new Error(`no content group ${key}`);
    return g;
  };
  const filtered = filters.kind !== 'all' || filters.source !== 'all';
  const review = group('review');
  const approved = group('approved');
  const ideas = group('ideas');
  const progress = group('progress');
  const closed = group('closed');
  const needsCount = review.count + approved.count + ideas.count;
  const needsShown = review.items.length + approved.items.length + ideas.items.length;
  const empty = list.items.length === 0 && groups.every((g) => g.count === 0);
  return (
    <div className="flex flex-col gap-7">
      <section className="y-sec" aria-label="Needs you">
        <h2 className="y-h2">
          Needs you <GroupCount shown={needsShown} count={needsCount} filtered={filtered} />
        </h2>
        {needsShown === 0 ? (
          <EmptyCard
            icon={<IconCheck className="size-[26px]" />}
            title="Nothing needs you"
            text={`When she finishes a text or finds an account she likes, it shows up here first.${empty ? ' Nothing is posted by her.' : ''}`}
          />
        ) : (
          <>
            <NeedsYouPart
              title="Texts to approve"
              items={review.items}
              now={now}
              selectedId={selectedId}
              onOpen={onOpen}
            />
            <NeedsYouPart
              title="Ready to post"
              items={approved.items}
              now={now}
              selectedId={selectedId}
              onOpen={onOpen}
            />
            <NeedsYouPart
              title="Accounts she wants to follow"
              items={ideas.items.filter((i) => isFollow(i))}
              now={now}
              selectedId={selectedId}
              onOpen={onOpen}
            />
            <NeedsYouPart
              title="Her new ideas"
              items={ideas.items.filter((i) => !isFollow(i))}
              now={now}
              selectedId={selectedId}
              onOpen={onOpen}
            />
          </>
        )}
      </section>

      <section className="y-sec" aria-label="In the works">
        <h2 className="y-h2">
          In the works{' '}
          <GroupCount shown={progress.items.length} count={progress.count} filtered={filtered} />
        </h2>
        {progress.items.length === 0 ? (
          <EmptyCard
            icon={<IconContent className="size-[26px]" />}
            title="She is not writing anything"
            text="You can give her a topic with New item, or wait until she has an idea of her own."
          />
        ) : (
          <div className="y-card">
            {progress.items.map((i) => (
              <QuietRow
                key={i.id}
                item={i}
                now={now}
                selected={selectedId === i.id}
                onOpen={onOpen}
              />
            ))}
          </div>
        )}
      </section>

      <OutThere
        group={group('published')}
        filtered={filtered}
        now={now}
        selectedId={selectedId}
        onOpen={onOpen}
      />

      {closed.count > 0 && (
        <details
          className="y-card y-fold"
          aria-label="Closed"
          open={closed.items.some((i) => i.id === selectedId) || undefined}
        >
          <summary>
            Closed{' '}
            <GroupCount shown={closed.items.length} count={closed.count} filtered={filtered} />
            {closed.items.some((i) => i.attention) && (
              <span className="y-badge" data-tone="warn">
                needs you
              </span>
            )}
          </summary>
          {closed.items.length === 0 ? (
            <p className="y-m border-t border-line px-4 py-2.5">{closed.empty}</p>
          ) : (
            <div className="border-t border-line">
              {closed.items.map((i) => (
                <QuietRow
                  key={i.id}
                  item={i}
                  now={now}
                  selected={selectedId === i.id}
                  onOpen={onOpen}
                />
              ))}
            </div>
          )}
        </details>
      )}
    </div>
  );
}

/**
 * The "New item" form: a kind (post, thread or reply), a title and what it should be about, filed
 * as a `content_new` request (no authenticator code: she drafts it, nothing is posted). Its status
 * line follows; once root answered, the list is read again.
 */
export function NewContentForm() {
  const auth = useAuth();
  const qc = useQueryClient();
  const titleId = useId();
  const pitchId = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ContentNewKind>('post');
  const [title, setTitle] = useState('');
  const [pitch, setPitch] = useState('');
  const [filed, setFiled] = useState<{ requestId: string; title: string } | null>(null);
  const request = useAdminRequest(filed?.requestId ?? null);
  const send = useMutation({
    mutationFn: (v: { kind: ContentNewKind; title: string; pitch: string }) =>
      postJson(
        CONTENT_PATHS.new,
        newContentBody(v.kind, v.title, v.pitch),
        createdSchema,
        auth.csrfToken,
      ).then(({ id }) => ({ requestId: id, title: v.title.trim() })),
    onSuccess: (f) => {
      setFiled(f);
      setOpen(false);
      setTitle('');
      setPitch('');
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const phase = reviewPhase({
    sending: send.isPending,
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
  const busy = phase === 'sending' || phase === 'waiting';
  const problem = newContentProblem(title, pitch);

  // The section's own box is dropped: its button sits with the page's tools, and the form and
  // the request's status line take a whole row under the page's head.
  return (
    <section className="contents" aria-label="New item">
      {(send.isError || filed !== null) && (
        <div className="order-last flex basis-full flex-col gap-2">
          {send.isError && <ErrorState error={send.error} />}
          {filed !== null &&
            (request.isError ? (
              <ErrorState error={request.error} onRetry={() => void request.refetch()} />
            ) : request.data === undefined ? (
              <SendingBanner />
            ) : (
              <RequestStatusBanner
                request={request.data}
                aside={<span className="truncate">{filed.title}</span>}
              />
            ))}
        </div>
      )}
      {!open ? (
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          disabled={busy}
          onClick={() => {
            setOpen(true);
          }}
        >
          New item
        </button>
      ) : (
        <form
          className="y-card order-last flex basis-full flex-col gap-2 p-4"
          aria-label="A new item on your topic"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem === null) send.mutate({ kind, title, pitch });
          }}
        >
          <p className="text-[12.5px] text-muted">Your topic: she drafts it, you approve it.</p>
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="font-medium">Kind</span>
            <Select
              label="Kind of the new item"
              value={kind}
              options={CONTENT_NEW_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))}
              onChange={setKind}
            />
            <span className="text-muted">for X</span>
          </div>
          <label htmlFor={titleId} className="text-[12.5px] font-medium">
            Title
          </label>
          <input
            id={titleId}
            type="text"
            maxLength={CONTENT_TITLE_MAX}
            required
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            className="y-control w-full text-[13px]"
          />
          <label htmlFor={pitchId} className="text-[12.5px] font-medium">
            What it should be about
          </label>
          <textarea
            id={pitchId}
            rows={3}
            maxLength={CONTENT_PITCH_MAX}
            required
            value={pitch}
            onChange={(e) => {
              setPitch(e.target.value);
            }}
            className="y-control w-full resize-y py-1.5 text-[13px]"
          />
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span className="tabular-nums">
              {String(pitch.length)} / {String(CONTENT_PITCH_MAX)}
            </span>
            {(title !== '' || pitch !== '') && problem !== null && (
              <span className="text-bad-fg">{problem}</span>
            )}
            <span className="ml-auto flex gap-2">
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                data-variant="ghost"
                onClick={() => {
                  setOpen(false);
                }}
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
                Ask her to draft it
              </button>
            </span>
          </div>
        </form>
      )}
    </section>
  );
}

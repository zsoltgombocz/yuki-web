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
  filterOptions,
  groupContent,
  kindLabel,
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
import { ContentStatusBadge, ReadyToPostLoader } from './content-item';
import { costText } from './kit/cost';
import { Select } from './kit/controls';
import { TableMessage } from './kit/data-table';
import { RelTime } from './kit/rel-time';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * The Content page's board: three lanes on top (waiting for you, ready to post, out there), the
 * ideas, the items in progress and the closed ones collapsed below, each counted from the list's
 * `counts`; filters for kind and source; and the form for a new item of the owner's own. Every
 * title and pitch is the model's or the owner's: rendered as React text only.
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

/** One item on the board: title, kind, status, where it came from, cost and when it moved. */
export function ContentCard({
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
  /** Shown under the card (the ready-to-post block in that lane). */
  children?: ReactNode;
}) {
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        data-attention={item.attention ? 'true' : undefined}
        className={`flex w-full flex-col gap-1 px-3 py-2.5 text-left hover:bg-raised ${selected ? 'bg-raised' : ''} ${item.attention ? 'border-l-2 border-l-warn' : ''}`}
        onClick={() => {
          onOpen(item.id);
        }}
      >
        <span className="flex flex-wrap items-center gap-2">
          {item.attention && (
            <span className="y-badge" data-tone="warn" title="Needs you">
              new
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">
            {item.title === '' ? '(untitled)' : item.title}
          </span>
          <ContentStatusBadge status={item.status} />
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-muted">
          <span>{kindLabel(item.kind)}</span>
          {item.label === 'private' && (
            <span className="y-badge" data-tone="warn">
              private
            </span>
          )}
          <span>from {sourceLabel(item.source.type)}</span>
          {item.currentVersion !== null && (
            <span className="tabular-nums">v{String(item.currentVersion)}</span>
          )}
          <span className="tabular-nums">{costText(item.costUsd)}</span>
          <span className="ml-auto">
            <RelTime iso={item.updatedAt} now={now} />
          </span>
        </span>
      </button>
      {children !== undefined && children !== false && <div className="px-3 pb-3">{children}</div>}
    </li>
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
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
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
    <span className="font-normal text-muted tabular-nums">
      {filtered ? `${String(shown)} of ${String(count)}` : String(count)}
    </span>
  );
}

/** The board: the three lanes, then the collapsed groups. */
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
  const lanes = groups.filter((g) => !g.collapsed);
  const below = groups.filter((g) => g.collapsed);
  const filtered = filters.kind !== 'all' || filters.source !== 'all';
  if (list.items.length === 0 && groups.every((g) => g.count === 0))
    return (
      <section className="y-card">
        <TableMessage
          icon="empty"
          title="No content yet"
          text="Her post and thread ideas show up here, and so does anything you start with New item. She drafts it, the core checks it, and it waits for you: nothing is posted by her."
        />
      </section>
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-3">
        {lanes.map((g) => (
          <section key={g.key} aria-label={g.title} className="flex min-w-0 flex-col gap-2">
            <h2 className="text-[13px] font-semibold">
              {g.title} <GroupCount shown={g.items.length} count={g.count} filtered={filtered} />
            </h2>
            {g.items.length === 0 ? (
              <p className="y-card px-3 py-2.5 text-[12.5px] text-muted">{g.empty}</p>
            ) : (
              <ul className="y-card overflow-hidden">
                {g.items.map((i) => (
                  <ContentCard
                    key={i.id}
                    item={i}
                    now={now}
                    selected={selectedId === i.id}
                    onOpen={onOpen}
                  >
                    {g.key === 'approved' && <ReadyToPostLoader id={i.id} />}
                  </ContentCard>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      {below.map((g) => (
        <details
          key={g.key}
          className="y-card"
          aria-label={g.title}
          open={g.items.some((i) => i.id === selectedId) || undefined}
        >
          <summary className="cursor-pointer px-3 py-2.5 text-[13px] font-semibold">
            {g.title} <GroupCount shown={g.items.length} count={g.count} filtered={filtered} />
            {g.items.some((i) => i.attention) && (
              <span className="y-badge ml-2" data-tone="warn">
                needs you
              </span>
            )}
          </summary>
          {g.items.length === 0 ? (
            <p className="border-t border-line px-3 py-2.5 text-[12.5px] text-muted">{g.empty}</p>
          ) : (
            <ul className="border-t border-line">
              {g.items.map((i) => (
                <ContentCard
                  key={i.id}
                  item={i}
                  now={now}
                  selected={selectedId === i.id}
                  onOpen={onOpen}
                />
              ))}
            </ul>
          )}
        </details>
      ))}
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

  return (
    <section className="flex flex-col gap-2" aria-label="New item">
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
      {!open ? (
        <div>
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
        </div>
      ) : (
        <form
          className="y-card flex flex-col gap-2 p-4"
          aria-label="A new item on your topic"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem === null) send.mutate({ kind, title, pitch });
          }}
        >
          <p className="text-[12.5px] text-muted">
            A post, thread or reply for X on your own topic. She drafts it, the core checks it, and
            it waits here for your approval; you post it yourself.
          </p>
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

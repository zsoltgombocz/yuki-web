import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isRouteUnsupported, retryUnlessUnsupported } from '../lib/core-support';
import { mindKeys, shortDateTime, visibilityLabel, type Visibility } from '../lib/mind';
import {
  fetchTimelinePage,
  IDEA_DECIDE_PATH,
  ideaActionPhase,
  ideaDecisionLabel,
  ideaDecisions,
  ideaStatusTone,
  MIND_TIMELINE_MIN_CORE,
  mindIdeasQuery,
  mindTimelineKeys,
  timelineKindLabel,
  type IdeaDecision,
  type MindIdea,
  type MindTimelineItem,
} from '../lib/mind-timeline';
import { createdSchema, isOpenRequest } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import {
  productionIdFromMessage,
  productionKeys,
  productionListQuery,
  waitsForStart,
} from '../lib/productions';
import { adminRequestQuery, useAdminRequest } from './admin-requests';
import { TableMessage } from './kit/data-table';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * The Mind page's Timeline (the major changes of her mind, newest first, each with its why) and
 * Ideas (her video ideas, which the owner accepts, defers or declines through an `idea_decide`
 * request). Every text is the model's: rendered as React text only, never as markup.
 */

/** A local date and time with the exact time on hover. */
function LocalTime({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={iso} className="tabular-nums">
      {shortDateTime(iso)}
    </time>
  );
}

/** The visibility of an entry in words ("public" or "private · Morgan"). */
function VisibilityText({
  visibility,
  people,
}: {
  visibility: Visibility;
  people: ReadonlyMap<string, string>;
}) {
  return (
    <span className={visibility.kind === 'private' ? 'text-brand-fg' : 'text-muted'}>
      {visibilityLabel(visibility, people)}
    </span>
  );
}

/** The note shown when the core is older than the timeline and ideas. */
function NeedsNewerCore({ what }: { what: string }) {
  return (
    <section className="y-card p-4">
      <p className="text-[13px] text-muted">
        {what} needs {MIND_TIMELINE_MIN_CORE}. Update yuki-core to see it here; the rest of the Mind
        page keeps working.
      </p>
    </section>
  );
}

/** One timeline entry: when, what, why, the node it is about and its visibility. */
export function TimelineEntry({
  item,
  people,
  onSelectNode,
}: {
  item: MindTimelineItem;
  people: ReadonlyMap<string, string>;
  onSelectNode: (id: string) => void;
}) {
  const title = item.nodeTitle === null || item.nodeTitle === '' ? null : item.nodeTitle;
  return (
    <li className="flex flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
        <LocalTime iso={item.ts} />
        <span className="y-badge" data-tone="quiet">
          {timelineKindLabel(item.kind, item.nodeType)}
        </span>
        {item.nodeId !== null ? (
          <button
            type="button"
            className="min-w-0 truncate text-left font-medium text-brand-fg hover:underline"
            title="Open this node in the graph"
            onClick={() => {
              if (item.nodeId !== null) onSelectNode(item.nodeId);
            }}
          >
            {title ?? '(untitled)'}
          </button>
        ) : (
          title !== null && <span className="min-w-0 truncate font-medium">{title}</span>
        )}
        <span className="ml-auto">
          <VisibilityText visibility={item.visibility} people={people} />
        </span>
      </div>
      <p className="text-[13.5px] break-words whitespace-pre-wrap">{item.what}</p>
      {item.why !== null && item.why !== '' && (
        <p className="text-[12.5px] break-words whitespace-pre-wrap text-muted">{item.why}</p>
      )}
    </li>
  );
}

/**
 * The Timeline tab: the major changes of her mind, newest first, with "Load more" while the core
 * has older ones. An older core without the route gets a short note instead.
 */
export function MindTimelinePanel({
  people,
  onSelectNode,
}: {
  people: ReadonlyMap<string, string>;
  onSelectNode: (id: string) => void;
}) {
  const q = useInfiniteQuery({
    queryKey: mindTimelineKeys.timeline,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => fetchTimelinePage(pageParam, signal),
    getNextPageParam: (last) => last.nextBefore,
    retry: retryUnlessUnsupported,
  });
  if (q.isError && isRouteUnsupported(q.error)) return <NeedsNewerCore what="The timeline" />;
  if (q.isPending)
    return <div className="y-skeleton h-40 w-full" aria-label="Loading the timeline" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const items = q.data.pages.flatMap((p) => p.items);
  return (
    <section className="y-card" aria-label="Timeline">
      {items.length === 0 ? (
        <TableMessage
          icon="empty"
          title="No major changes yet"
          text="New opinions, projects and habits, opinions that changed a lot, finished projects, habits that faded or were dropped, strong sparks, video ideas and research outcomes show up here with their why."
        />
      ) : (
        <>
          <ol className="flex flex-col">
            {items.map((item) => (
              <TimelineEntry
                key={item.eventId}
                item={item}
                people={people}
                onSelectNode={onSelectNode}
              />
            ))}
          </ol>
          <div className="flex justify-center px-4 py-3 text-[12px] text-muted">
            {q.hasNextPage ? (
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                disabled={q.isFetchingNextPage}
                onClick={() => void q.fetchNextPage()}
              >
                {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </button>
            ) : (
              <span>All {items.length.toLocaleString()} entries shown</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** One video idea: title, pitch, goal, status, times, project status and (while open) decisions. */
export function IdeaCard({
  idea,
  people,
  busy,
  sending,
  onDecide,
  onSelectNode,
  productionId = null,
  productionState = null,
}: {
  idea: MindIdea;
  people: ReadonlyMap<string, string>;
  /** A decision about this idea waits for the server. */
  busy: boolean;
  /** The production accepting this idea created, when the core has one. */
  productionId?: string | null;
  /** That production's state, when known (an accepted idea waits for the owner's Start). */
  productionState?: string | null;
  /** Which decision is on its way to yuki-web. */
  sending: IdeaDecision | null;
  onDecide: (d: IdeaDecision) => void;
  onSelectNode: (id: string) => void;
}) {
  const decisions = ideaDecisions(idea.status);
  return (
    <li className="y-card flex flex-col gap-2.5 p-4" aria-label={`Video idea ${idea.title}`}>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <button
          type="button"
          className="min-w-0 text-left text-[14px] font-semibold break-words hover:underline"
          title="Open this project in the graph"
          onClick={() => {
            onSelectNode(idea.nodeId);
          }}
        >
          {idea.title === '' ? '(untitled)' : idea.title}
        </button>
        <StatusBadge tone={ideaStatusTone(idea.status)} label={idea.status} />
        <span className="ml-auto">
          <VisibilityText visibility={idea.visibility} people={people} />
        </span>
      </div>
      {idea.pitch !== '' && (
        <p className="text-[13.5px] break-words whitespace-pre-wrap">{idea.pitch}</p>
      )}
      {idea.goal !== '' && (
        <p className="text-[12.5px] break-words whitespace-pre-wrap text-muted">
          <span className="label mr-1.5">Goal</span>
          {idea.goal}
        </p>
      )}
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
        <div className="flex gap-1">
          <dt>Proposed</dt>
          <dd>
            <LocalTime iso={idea.proposedAt} />
          </dd>
        </div>
        {idea.decidedAt !== null && (
          <div className="flex gap-1">
            <dt>Decided</dt>
            <dd>
              <LocalTime iso={idea.decidedAt} />
            </dd>
          </div>
        )}
        <div className="flex gap-1">
          <dt>Project</dt>
          <dd>
            {idea.projectStatus === '' ? '–' : idea.projectStatus}
            {idea.notes > 0 &&
              ` · ${String(idea.notes)} progress note${idea.notes === 1 ? '' : 's'}`}
          </dd>
        </div>
        {productionId !== null && (
          <div className="flex gap-1">
            <dt>Production</dt>
            <dd>
              <ProductionLink id={productionId} />
              {productionState !== null && waitsForStart(productionState) && (
                <span className="text-warn-fg"> · waits for you to press Start</span>
              )}
            </dd>
          </div>
        )}
      </dl>
      {decisions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {decisions.map((d) => (
            <button
              key={d}
              type="button"
              className="y-btn"
              data-size="sm"
              {...(d === 'accept' ? { 'data-variant': 'primary' } : {})}
              disabled={busy || sending !== null}
              onClick={() => {
                onDecide(d);
              }}
            >
              {sending === d ? 'Sending…' : ideaDecisionLabel(d)}
            </button>
          ))}
          {busy && <span className="text-[12px] text-subtle">Waiting for the server…</span>}
        </div>
      )}
    </li>
  );
}

/** A link to a production on the Productions page. */
function ProductionLink({ id }: { id: string }) {
  return (
    <Link
      to={`/productions?production=${encodeURIComponent(id)}`}
      className="text-brand-fg hover:underline"
    >
      Open the production
    </Link>
  );
}

/** A decision filed from the Ideas tab. */
interface FiledIdea {
  ideaId: string;
  title: string;
  requestId: string;
  decision: IdeaDecision;
}

/** The outcome of one filed decision; reads the ideas and timeline again once root answered. */
function FiledOutcome({ filed, onDismiss }: { filed: FiledIdea; onDismiss: () => void }) {
  const qc = useQueryClient();
  const request = useAdminRequest(filed.requestId);
  const phase = ideaActionPhase({ sending: false, filed: true, request: request.data });
  const handled = useRef(false);
  useEffect(() => {
    if ((phase !== 'done' && phase !== 'refused') || handled.current) return;
    handled.current = true;
    void qc.invalidateQueries({ queryKey: mindTimelineKeys.ideas });
    void qc.invalidateQueries({ queryKey: mindTimelineKeys.timeline });
    void qc.invalidateQueries({ queryKey: mindKeys.node(filed.ideaId) });
    void qc.invalidateQueries({ queryKey: productionKeys.all });
  }, [phase, qc, filed.ideaId]);
  // Accepting an idea on a core with productions creates one: root's message names it.
  const createdProduction =
    request.data?.status === 'applied' && request.data.result !== null
      ? productionIdFromMessage(request.data.result.message)
      : null;
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        {request.isError ? (
          <ErrorState error={request.error} onRetry={() => void request.refetch()} />
        ) : request.data === undefined ? (
          <SendingBanner />
        ) : (
          <RequestStatusBanner
            request={request.data}
            aside={<span className="truncate">{filed.title}</span>}
          />
        )}
        {createdProduction !== null && (
          <p className="mt-1 text-[12.5px]">
            Its production waits for you to press Start on the Productions page; nothing is
            researched before. <ProductionLink id={createdProduction} />
          </p>
        )}
      </div>
      {(phase === 'done' || phase === 'refused') && (
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant="ghost"
          onClick={onDismiss}
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

/**
 * The Ideas tab: her video ideas, open ones first. Proposed and deferred ones offer Accept, Defer
 * and Decline, each filing an `idea_decide` request; its outcome stays above the
 * list. An older core without the route gets a short note instead.
 */
export function MindIdeasPanel({
  people,
  onSelectNode,
}: {
  people: ReadonlyMap<string, string>;
  onSelectNode: (id: string) => void;
}) {
  const auth = useAuth();
  const qc = useQueryClient();
  const [filed, setFiled] = useState<FiledIdea[]>([]);
  const list = useQuery(mindIdeasQuery());
  // The productions accepted ideas created (an older core has none: the link is just left out).
  const productions = useQuery(productionListQuery());
  const productionOf = new Map(
    (productions.data?.items ?? []).map((p) => [p.projectId, p] as const),
  );
  const send = useMutation({
    mutationFn: (v: { ideaId: string; title: string; decision: IdeaDecision }) =>
      postJson(
        IDEA_DECIDE_PATH,
        { id: v.ideaId, decision: v.decision },
        createdSchema,
        auth.csrfToken,
      ).then(({ id }) => ({ ...v, requestId: id })),
    onSuccess: (f) => {
      setFiled((prev) => [f, ...prev.filter((p) => p.ideaId !== f.ideaId)]);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const filedRequests = useQueries({ queries: filed.map((f) => adminRequestQuery(f.requestId)) });
  /** Ideas whose decision still waits for the server (their buttons stay disabled). */
  const waiting = new Set(
    filed
      .filter((f, i) => {
        const data = filedRequests[i]?.data;
        return data === undefined || isOpenRequest(data);
      })
      .map((f) => f.ideaId),
  );

  if (list.isError && isRouteUnsupported(list.error)) return <NeedsNewerCore what="Video ideas" />;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] text-muted">
        Video ideas she came up with. Accepting one makes it a project of hers and, on a newer core,
        a production that waits for you to press Start on the Productions page: research begins only
        then, and nothing is published automatically.
      </p>
      {send.isError && <ErrorState error={send.error} />}
      {filed.length > 0 && (
        <div className="flex flex-col gap-2" aria-label="Decisions sent">
          {filed.map((f) => (
            <FiledOutcome
              key={f.requestId}
              filed={f}
              onDismiss={() => {
                setFiled((prev) => prev.filter((p) => p.requestId !== f.requestId));
              }}
            />
          ))}
        </div>
      )}
      {list.isPending ? (
        <div className="y-skeleton h-40 w-full" aria-label="Loading the video ideas" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <div className="y-card">
          <TableMessage
            icon="empty"
            title="No video ideas yet"
            text="When one of her projects turns into a video idea, it shows up here for you to accept, defer or decline."
          />
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.items.map((idea) => (
            <IdeaCard
              key={idea.nodeId}
              idea={idea}
              people={people}
              busy={waiting.has(idea.nodeId)}
              sending={
                send.isPending && send.variables.ideaId === idea.nodeId
                  ? send.variables.decision
                  : null
              }
              onDecide={(decision) => {
                send.mutate({ ideaId: idea.nodeId, title: idea.title, decision });
              }}
              onSelectNode={onSelectNode}
              productionId={productionOf.get(idea.nodeId)?.id ?? null}
              productionState={productionOf.get(idea.nodeId)?.state ?? null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { Markdown } from '../components/markdown';
import { StepUpDialog } from '../components/step-up-dialog';
import { IconRefresh, IconUpdate } from '../components/icons';
import { Collapsible } from '../components/kit/details-block';
import { Badge, EmptyState, ErrorState } from '../components/ui';
import {
  setTrackedUpdate,
  trackedUpdate,
  UpdateProgressView,
  updateErrorMessage,
} from '../components/update-progress';
import { getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { createdSchema, type AdminRequest } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import {
  healthSchema,
  newerReleases,
  recommendedRelease,
  releaseKeys,
  releasesSchema,
  type Release,
  type Releases,
} from '../lib/releases';
import { statusSchema } from '../lib/schemas';
import { usePersonaName } from '../lib/persona-name';

/** How often the release list is re-read while it still names the release before an update. */
export const LIST_CATCH_UP_MS = 5_000;

/** Whether, after an update finished, the release list still names another release than the running one. */
export function listBehind(
  finished: boolean,
  running: string | undefined,
  listed: string | undefined,
): boolean {
  return finished && running !== undefined && listed !== undefined && running !== listed;
}

/** One release newer than the installed one: version, date, pinned web, notes, update button. */
export function ReleaseItem({
  release,
  recommended,
  disabled,
  onUpdate,
}: {
  release: Release;
  recommended: boolean;
  disabled: boolean;
  onUpdate: (r: Release) => void;
}) {
  return (
    <article className="flex flex-col gap-3 border-b border-line py-4 first:pt-0 last:border-0 last:pb-0">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-mono text-[15px] font-semibold">{release.tag}</h3>
          {recommended && <Badge tone="accent">newest</Badge>}
          {release.installable ? (
            <Badge tone="good">installable</Badge>
          ) : (
            <Badge tone="warn" title="The release has no tarball or checksum yet">
              not installable
            </Badge>
          )}
          <span className="text-[12px] text-muted">
            published{' '}
            <time dateTime={release.publishedAt}>{formatDateTime(release.publishedAt)}</time>
          </span>
          <span className="text-[12px] text-muted">· web {release.web ?? 'not pinned'}</span>
        </div>
        {release.installable && (
          <button
            type="button"
            className="y-btn"
            data-variant={recommended ? 'primary' : undefined}
            disabled={disabled}
            onClick={() => {
              onUpdate(release);
            }}
          >
            Update to {release.tag}
          </button>
        )}
      </header>
      {release.notes.trim() === '' ? (
        <p className="text-[13px] text-muted">No release notes.</p>
      ) : (
        <details open={recommended} className="group">
          <summary className="y-section-label cursor-pointer">Release notes</summary>
          <Markdown source={release.notes} className="mt-2 text-[13px]" />
        </details>
      )}
    </article>
  );
}

/** The outcome of "Check for updates" in one quiet line (the full request is under Requests). */
export function RefreshLine({ request }: { request: AdminRequest }) {
  const ok = request.status === 'applied';
  const text =
    request.result?.message ??
    request.resultError?.message ??
    (request.status === 'expired' ? 'the server did not take the request' : request.status);
  return (
    <p
      role="status"
      className={`mt-2 flex items-start gap-1.5 text-[12px] ${ok ? 'text-muted' : 'text-bad-fg'}`}
    >
      <span aria-hidden="true" className={ok ? 'text-ok-fg' : undefined}>
        {ok ? '✓' : '!'}
      </span>
      <span className="min-w-0 break-words">
        {ok ? `Checked: ${text}` : `The check failed: ${text}`}
      </span>
    </p>
  );
}

/** Installed versions, when the list was fetched (and its error), and "Check for updates". */
function InstalledCard({ list }: { list: Releases }) {
  const auth = useAuth();
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['status'],
    queryFn: ({ signal }) => getJson('/api/v1/status', statusSchema, {}, signal),
  });
  const health = useQuery({
    queryKey: releaseKeys.health,
    queryFn: ({ signal }) => getJson('/healthz', healthSchema, {}, signal),
  });
  const [refreshId, setRefreshId] = useState<string | null>(null);
  const refresh = useAdminRequest(refreshId);
  const handled = useRef<string | null>(null);
  const refreshDone =
    refresh.data !== undefined &&
    refresh.data.status !== 'pending' &&
    refresh.data.status !== 'running';
  useEffect(() => {
    if (!refreshDone || refreshId === null || handled.current === refreshId) return;
    handled.current = refreshId;
    void qc.invalidateQueries({ queryKey: releaseKeys.list });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [refreshDone, refreshId, qc]);

  const start = useMutation({
    mutationFn: () => postJson('/admin/releases/refresh', {}, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      setRefreshId(id);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const checking = start.isPending || (refreshId !== null && !refreshDone);
  const coreRunning = status.data?.version;

  const newest = recommendedRelease(list);
  return (
    <section className="y-card p-4" aria-label="Versions">
      <header className="mb-3 flex items-start justify-between gap-3">
        <h2 className="y-card-title">Versions</h2>
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          disabled={checking}
          onClick={() => {
            start.mutate();
          }}
        >
          <IconRefresh className="size-3.5" />
          {checking ? 'Checking…' : 'Check for updates'}
        </button>
      </header>
      <div className="flex items-stretch gap-2">
        <div className="flex-1 rounded-lg border border-line bg-raised p-3">
          <div className="text-[11.5px] text-muted">Installed</div>
          <div className="font-mono text-[17px] font-semibold">
            {list.installed?.core ?? 'unknown'}
          </div>
        </div>
        {newest !== null && (
          <>
            <span className="self-center text-subtle" aria-hidden="true">
              →
            </span>
            <div className="flex-1 rounded-lg border border-brand/40 bg-brand-soft p-3">
              <div className="text-[11.5px] text-muted">Available</div>
              <div className="font-mono text-[17px] font-semibold">{newest.version}</div>
            </div>
          </>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
        <dt className="text-muted">yuki-core running</dt>
        <dd className="text-right font-mono">{coreRunning ?? 'unknown'}</dd>
        <dt className="text-muted">yuki-web</dt>
        <dd className="text-right font-mono">
          {list.installed?.web ?? 'unknown'}
          {health.data !== undefined && health.data.version !== list.installed?.web && (
            <span className="text-muted"> (this console: {health.data.version})</span>
          )}
        </dd>
        <dt className="text-muted">Release list</dt>
        <dd className="text-right">
          {list.fetchedAt === null ? (
            'not fetched yet'
          ) : (
            <time dateTime={list.fetchedAt}>checked {formatDateTime(list.fetchedAt)}</time>
          )}
        </dd>
      </dl>
      {list.error !== undefined && (
        <p role="alert" className="mt-3 text-[12.5px] text-warn-fg">
          The last check failed: {list.error}
        </p>
      )}
      {start.isError && (
        <div className="mt-3">
          <ErrorState error={start.error} />
        </div>
      )}
      {refreshId !== null && refresh.data !== undefined && refreshDone && (
        <RefreshLine request={refresh.data} />
      )}
      <p className="mt-3 text-[11.5px] text-muted">
        The server fetches the list itself (hourly, and when you check), never through this page.
      </p>
    </section>
  );
}

/** Update: installed versions, newer releases with their notes, the update and its progress. */
export function UpdatePage() {
  const auth = useAuth();
  const name = usePersonaName();
  const qc = useQueryClient();
  const [tracked, setTracked] = useState<string | null>(() => trackedUpdate());
  const [finished, setFinished] = useState(false);
  const running = useQuery({
    queryKey: ['status'],
    queryFn: ({ signal }) => getJson('/api/v1/status', statusSchema, {}, signal),
  });
  const list = useQuery({
    queryKey: releaseKeys.list,
    queryFn: ({ signal }) => getJson('/admin/releases', releasesSchema, {}, signal),
    // The server stamps the newly installed version on its list within a minute of an update:
    // re-read it until it names the release that is running now.
    refetchInterval: (q) =>
      listBehind(finished, running.data?.version, q.state.data?.installed?.core)
        ? LIST_CATCH_UP_MS
        : false,
  });
  const [target, setTarget] = useState<Release | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const update = useMutation({
    mutationFn: (input: { tag: string; code: string }) =>
      postJson(
        '/admin/update',
        { tag: input.tag, totpCode: input.code },
        createdSchema,
        auth.csrfToken,
      ),
    onSuccess: ({ id }) => {
      setTarget(null);
      setTrackedUpdate(id);
      setTracked(id);
      setFinished(false);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
    onError: (e) => {
      setDialogError(updateErrorMessage(e));
    },
  });

  const onFinal = useCallback(() => {
    setFinished(true);
    void qc.invalidateQueries({ queryKey: ['status'] });
    void qc.invalidateQueries({ queryKey: releaseKeys.list });
    void qc.invalidateQueries({ queryKey: releaseKeys.health });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [qc]);

  const busy = tracked !== null && !finished;
  const newer = list.data === undefined ? [] : newerReleases(list.data);
  const recommended = list.data === undefined ? null : recommendedRelease(list.data);

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">Update</h1>
            <p className="mt-0.5 max-w-3xl text-[13px] text-muted">
              {busy
                ? 'An update is running; you can leave this page, it keeps going.'
                : list.data === undefined
                  ? 'Install a newer yuki-core release'
                  : recommended !== null
                    ? `yuki-core ${list.data.installed?.core ?? '?'} · ${recommended.tag} is available`
                    : `yuki-core ${list.data.installed?.core ?? '?'} · up to date`}
            </p>
          </div>
          {recommended !== null && !busy && (
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              disabled={update.isPending}
              onClick={() => {
                setDialogError(null);
                setTarget(recommended);
              }}
            >
              <IconUpdate className="size-4" />
              Update to {recommended.tag}
            </button>
          )}
        </div>
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,26rem)]">
          <div className="flex min-w-0 flex-col gap-4">
            {tracked !== null && (
              <section className="y-card p-4" aria-label="Progress">
                <header className="mb-3 flex items-start justify-between gap-3">
                  <h2 className="y-card-title">Progress</h2>
                  {finished ? (
                    <button
                      type="button"
                      className="y-btn"
                      data-size="sm"
                      data-variant="ghost"
                      onClick={() => {
                        setTrackedUpdate(null);
                        setTracked(null);
                      }}
                    >
                      Dismiss
                    </button>
                  ) : (
                    <span className="text-[12px] text-muted">
                      You can leave this page — it keeps running.
                    </span>
                  )}
                </header>
                <UpdateProgressView key={tracked} id={tracked} onFinal={onFinal} />
              </section>
            )}
            <section className="y-card p-4" aria-label="Available releases">
              <h2 className="y-card-title mb-3">Available releases</h2>
              {list.isPending ? (
                <div className="y-skeleton h-24 w-full" />
              ) : list.isError ? (
                <ErrorState error={list.error} onRetry={() => void list.refetch()} />
              ) : list.data.fetchedAt === null ? (
                <EmptyState>
                  The server has not fetched the release list yet. Use “Check for updates”.
                </EmptyState>
              ) : newer.length === 0 ? (
                <EmptyState>
                  yuki-core is up to date ({list.data.installed?.core ?? 'unknown'}).
                </EmptyState>
              ) : (
                <div className="flex flex-col">
                  {newer.map((r) => (
                    <ReleaseItem
                      key={r.tag}
                      release={r}
                      recommended={r.tag === recommended?.tag}
                      disabled={busy || update.isPending}
                      onUpdate={(rel) => {
                        setDialogError(null);
                        setTarget(rel);
                      }}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
          <div className="flex flex-col gap-4">
            {list.data !== undefined && <InstalledCard list={list.data} />}
            <p className="text-[12px] text-muted">
              The server checks the request again and runs the update as root; yuki-web is updated
              to the version the release pins. If the checks after installing fail, the previous
              release is restored automatically.
            </p>
          </div>
        </div>
        <Collapsible title="Requests" note="updates and release checks">
          <RequestsPanel actions={['update', 'refresh_releases']} />
        </Collapsible>
      </div>
      {target !== null && (
        <StepUpDialog
          title={`Update to ${target.tag}`}
          confirmLabel={`Update to ${target.tag}`}
          busy={update.isPending}
          error={dialogError}
          onClose={() => {
            setTarget(null);
          }}
          onConfirm={(code) => {
            setDialogError(null);
            update.mutate({ tag: target.tag, code });
          }}
        >
          <p className="mb-2">
            Install yuki-core <span className="font-mono text-xs">{target.tag}</span>
            {list.data?.installed !== undefined && list.data.installed !== null && (
              <>
                {' '}
                (installed: <span className="font-mono text-xs">{list.data.installed.core}</span>)
              </>
            )}
            {target.web !== null && (
              <>
                {' '}
                and yuki-web <span className="font-mono text-xs">{target.web}</span>
              </>
            )}
            .
          </p>
          <ul className="list-disc pl-5 text-muted">
            <li>{name} and this web console restart; the page reconnects by itself.</li>
            <li>It takes a few minutes. A backup is made first.</li>
            <li>
              If the checks after installing fail, the previous release is restored automatically.
            </li>
          </ul>
        </StepUpDialog>
      )}
    </>
  );
}

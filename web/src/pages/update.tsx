import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminRequest } from '../components/admin-requests';
import { RequestsFold } from '../components/requests-fold';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { Markdown } from '../components/markdown';
import { StepUpDialog } from '../components/step-up-dialog';
import { IconRefresh } from '../components/icons';
import { Badge, PageHeader } from '../components/ui';
import {
  setTrackedUpdate,
  trackedUpdate,
  UpdateProgressView,
  updateErrorMessage,
} from '../components/update-progress';
import { errorMessage, getJson, postJson } from '../lib/api';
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

/** One release newer than the installed one: version, date, pinned web, notes, install button. */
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
    <article className="y-row" aria-label={`Version ${release.version}`}>
      <div className="y-rt">
        <h3 className="y-t">Version {release.version}</h3>
        {recommended && <Badge tone="accent">newest</Badge>}
        {release.installable ? (
          <Badge tone="good">installable</Badge>
        ) : (
          <Badge tone="warn" title="The release has no tarball or checksum yet">
            not installable
          </Badge>
        )}
      </div>
      <p className="y-d y-dots flex flex-wrap gap-x-2">
        <span>
          published{' '}
          <time dateTime={release.publishedAt}>{formatDateTime(release.publishedAt)}</time>
        </span>
        <span>web {release.web ?? 'not pinned'}</span>
        <span className="font-mono">{release.tag}</span>
      </p>
      {release.notes.trim() === '' ? (
        <p className="y-m">No release notes.</p>
      ) : (
        <details open={recommended} className="y-fold">
          <summary>What is new</summary>
          <Markdown source={release.notes} className="mt-2 text-[13px]" />
        </details>
      )}
      {release.installable && (
        <div className="y-acts">
          <button
            type="button"
            className="y-btn"
            data-variant={recommended ? 'primary' : undefined}
            disabled={disabled}
            onClick={() => {
              onUpdate(release);
            }}
          >
            Install {release.version}
          </button>
          {recommended && (
            <span className="y-d">
              A few minutes. A backup is made first; she is away while it runs.
            </span>
          )}
        </div>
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

/** "Check for updates": files `refresh_releases` and re-reads the list when root answered. */
function useReleaseCheck() {
  const auth = useAuth();
  const qc = useQueryClient();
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
  return {
    checking,
    check: () => {
      start.mutate();
    },
    error: start.isError ? start.error : null,
    done: refreshId !== null && refresh.data !== undefined && refreshDone ? refresh.data : null,
  };
}

/** What is installed and running, and when the release list was fetched (and its error). */
function InstalledSection({ list }: { list: Releases }) {
  const status = useQuery({
    queryKey: ['status'],
    queryFn: ({ signal }) => getJson('/api/v1/status', statusSchema, {}, signal),
  });
  const health = useQuery({
    queryKey: releaseKeys.health,
    queryFn: ({ signal }) => getJson('/healthz', healthSchema, {}, signal),
  });
  const coreRunning = status.data?.version;
  return (
    <section className="y-sec" aria-label="Installed">
      <h2 className="y-h2">Installed</h2>
      <div className="y-card y-pad flex flex-col gap-3">
        <dl className="y-kv">
          <dt>yuki-core</dt>
          <dd className="font-mono">{list.installed?.core ?? 'unknown'}</dd>
          <dt>yuki-core running</dt>
          <dd className="font-mono">{coreRunning ?? 'unknown'}</dd>
          <dt>yuki-web</dt>
          <dd className="font-mono">
            {list.installed?.web ?? 'unknown'}
            {health.data !== undefined && health.data.version !== list.installed?.web && (
              <span className="font-sans text-muted"> (this console: {health.data.version})</span>
            )}
          </dd>
          <dt>Release list</dt>
          <dd>
            {list.fetchedAt === null ? (
              'not fetched yet'
            ) : (
              <time dateTime={list.fetchedAt}>checked {formatDateTime(list.fetchedAt)}</time>
            )}
          </dd>
        </dl>
        {list.error !== undefined && (
          <p role="alert" className="y-request" data-tone="warn">
            <span className="y-request-dot" aria-hidden="true" />
            <span>The last check failed: {list.error}</span>
          </p>
        )}
        <p className="y-d">
          The server fetches the list itself (hourly, and when you check), never through this page.
        </p>
      </div>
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
  const check = useReleaseCheck();

  return (
    <>
      <div className="y-page">
        <PageHeader
          title="Update"
          description={
            busy
              ? 'An update is running; you can leave this page, it keeps going.'
              : list.data === undefined
                ? 'New versions of yuki-core.'
                : recommended !== null
                  ? `yuki-core ${list.data.installed?.core ?? '?'} · ${recommended.tag} is available`
                  : `yuki-core ${list.data.installed?.core ?? '?'} · up to date`
          }
          actions={
            <button
              type="button"
              className="y-btn"
              aria-busy={check.checking ? 'true' : undefined}
              disabled={check.checking}
              onClick={check.check}
            >
              {!check.checking && <IconRefresh className="size-3.5" />}
              {check.checking ? 'Checking…' : 'Check for updates'}
            </button>
          }
        />
        {check.error !== null && (
          <p className="y-request" data-tone="bad" role="alert">
            <span className="y-request-dot" aria-hidden="true" />
            <span>{errorMessage(check.error)}</span>
          </p>
        )}
        {check.done !== null && <RefreshLine request={check.done} />}
        {tracked !== null && (
          <section className="y-sec" aria-label="Progress">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="y-h2">{finished ? 'The update' : 'Installing'}</h2>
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
                <span className="y-d">You can leave this page. It keeps running.</span>
              )}
            </div>
            <div className="y-card y-pad">
              <UpdateProgressView key={tracked} id={tracked} onFinal={onFinal} />
            </div>
          </section>
        )}
        {list.isPending ? (
          <section className="y-sec" aria-label="Ready to install">
            <h2 className="y-h2">Ready to install</h2>
            <SkeletonRows rows={2} label="Loading the releases" />
          </section>
        ) : list.isError ? (
          <LoadFailed what="The releases" error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data.fetchedAt === null ? (
          <EmptyCard title="No release list yet">
            The server has not fetched the release list yet. Use “Check for updates”.
          </EmptyCard>
        ) : newer.length === 0 ? (
          <EmptyCard title="You have the newest version">
            yuki-core {list.data.installed?.core ?? 'unknown'} is up to date. The server checks
            again every hour.
          </EmptyCard>
        ) : (
          <section className="y-sec" aria-label="Ready to install">
            <h2 className="y-h2">
              Ready to install <span className="y-h2-n">{newer.length}</span>
            </h2>
            <div className="y-card">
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
            <p className="y-d">
              The server checks the request again and runs the update as root; yuki-web is updated
              to the version the release pins. If the checks after installing fail, the previous
              release is restored automatically.
            </p>
          </section>
        )}
        {list.data !== undefined && <InstalledSection list={list.data} />}
        <RequestsFold
          title="Requests"
          note="updates and release checks"
          actions={['update', 'refresh_releases']}
        />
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

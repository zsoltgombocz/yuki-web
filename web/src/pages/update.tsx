import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RequestOutcome, RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { Markdown } from '../components/markdown';
import { StepUpDialog } from '../components/step-up-dialog';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  KeyValues,
  PageHeader,
  Spinner,
} from '../components/ui';
import {
  setTrackedUpdate,
  trackedUpdate,
  UpdateProgressView,
  updateErrorMessage,
} from '../components/update-progress';
import { getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { createdSchema } from '../lib/persona';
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
    <article className="flex flex-col gap-3 border-b border-zinc-100 py-4 first:pt-0 last:border-0 last:pb-0 dark:border-zinc-800/60">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold">{release.tag}</h3>
          {recommended && <Badge tone="accent">newest</Badge>}
          {release.installable ? (
            <Badge tone="good">installable</Badge>
          ) : (
            <Badge tone="warn" title="The release has no tarball or checksum yet">
              not installable
            </Badge>
          )}
          <span className="text-xs text-zinc-500">
            published{' '}
            <time dateTime={release.publishedAt}>{formatDateTime(release.publishedAt)}</time>
          </span>
          <span className="text-xs text-zinc-500">· web {release.web ?? 'not pinned'}</span>
        </div>
        {release.installable && (
          <button
            type="button"
            className={`btn ${recommended ? 'btn-primary' : ''}`}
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
        <p className="text-zinc-500">No release notes.</p>
      ) : (
        <details open={recommended} className="group">
          <summary className="cursor-pointer text-xs font-medium text-accent-700 dark:text-accent-300">
            Release notes
          </summary>
          <Markdown source={release.notes} className="mt-2" />
        </details>
      )}
    </article>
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

  return (
    <Card
      title="Installed"
      actions={
        <button
          type="button"
          className="btn"
          disabled={checking}
          onClick={() => {
            start.mutate();
          }}
        >
          {checking ? 'Checking…' : 'Check for updates'}
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        <KeyValues
          items={[
            [
              'yuki-core',
              <span key="core" className="font-mono text-xs">
                {list.installed?.core ?? 'unknown'}
                {coreRunning !== undefined && coreRunning !== list.installed?.core && (
                  <span className="text-zinc-500"> (running: {coreRunning})</span>
                )}
              </span>,
            ],
            [
              'yuki-web',
              <span key="web" className="font-mono text-xs">
                {list.installed?.web ?? 'unknown'}
                {health.data !== undefined && health.data.version !== list.installed?.web && (
                  <span className="text-zinc-500"> (this console: {health.data.version})</span>
                )}
              </span>,
            ],
            [
              'Release list',
              list.fetchedAt === null ? (
                'not fetched yet'
              ) : (
                <time key="fetched" dateTime={list.fetchedAt}>
                  checked {formatDateTime(list.fetchedAt)}
                </time>
              ),
            ],
          ]}
        />
        {list.error !== undefined && (
          <p role="alert" className="text-amber-700 dark:text-amber-300">
            The last check failed: {list.error}
          </p>
        )}
        {start.isError && <ErrorState error={start.error} />}
        {refreshId !== null && refresh.data !== undefined && refreshDone && (
          <RequestOutcome request={refresh.data} />
        )}
        <p className="text-xs text-zinc-500">
          The server fetches the list itself (hourly, and when you check), never through this page.
        </p>
      </div>
    </Card>
  );
}

/** Update: installed versions, newer releases with their notes, the update and its progress. */
export function UpdatePage() {
  const auth = useAuth();
  const name = usePersonaName();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: releaseKeys.list,
    queryFn: ({ signal }) => getJson('/admin/releases', releasesSchema, {}, signal),
  });
  const [tracked, setTracked] = useState<string | null>(() => trackedUpdate());
  const [finished, setFinished] = useState(false);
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
      <PageHeader
        title="Update"
        description="Install a newer yuki-core release. The server checks the request again and runs the update as root; yuki-web is updated to the version the release pins. If the checks after installing fail, the previous release is restored automatically."
      />
      <div className="flex flex-col gap-4">
        {tracked !== null && (
          <Card
            title="Update request"
            actions={
              finished ? (
                <button
                  type="button"
                  className="btn px-2 py-1 text-xs"
                  onClick={() => {
                    setTrackedUpdate(null);
                    setTracked(null);
                  }}
                >
                  Dismiss
                </button>
              ) : undefined
            }
          >
            <UpdateProgressView key={tracked} id={tracked} onFinal={onFinal} />
          </Card>
        )}
        {list.isPending ? (
          <Spinner />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <>
            <InstalledCard list={list.data} />
            <Card title="Available releases">
              {list.data.fetchedAt === null ? (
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
            </Card>
          </>
        )}
        <Card title="Requests">
          <RequestsPanel actions={['update', 'refresh_releases']} />
        </Card>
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
          <ul className="list-disc pl-5 text-zinc-600 dark:text-zinc-400">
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

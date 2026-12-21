import { useState } from 'react';
import { formatDateTime } from '../lib/format';
import type { ConfigVersion, ConfigView } from '../lib/settings';
import { useConfigHistory, useConfigVersion } from '../lib/settings-queries';
import { actionLabel, shortId } from './admin-requests';
import { FileDiffView } from './diff-view';
import { Card, EmptyState, ErrorState, Spinner } from './ui';

/** One saved version compared with the live file (red: live now, green: the version). */
export function ConfigVersionDiff({
  id,
  live,
}: {
  id: string;
  live: Pick<ConfigView, 'file' | 'text'>;
}) {
  const q = useConfigVersion(id);
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} />;
  if (q.data.text === live.text)
    return <EmptyState>This version is identical to the live file.</EmptyState>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">
        What a rollback to this version would change (red: live now, green: the version).
      </p>
      <FileDiffView
        name={live.file}
        before={live.text}
        after={q.data.text}
        labels={{ before: 'Live', after: `Version ${id}` }}
      />
    </div>
  );
}

/**
 * The saved config versions: when, which change saved it, the keys that change touched and its
 * note, each with "Compare with live" and "Roll back…".
 */
export function SettingsHistory({
  live,
  onRollback,
  busy,
}: {
  live: Pick<ConfigView, 'file' | 'text'>;
  /** Opens the step-up dialog for a rollback to this version. */
  onRollback: (v: ConfigVersion) => void;
  /** A config request is on its way: no new rollback. */
  busy: boolean;
}) {
  const history = useConfigHistory();
  const [compare, setCompare] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-muted">
        Every change saves the file as it was before, so it can be restored. A rollback restores a
        version exactly, comments included. The file before the rollback is saved too, so a rollback
        can be undone.
      </p>
      {history.isPending ? (
        <Spinner />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data.versions.length === 0 ? (
        <EmptyState>No saved versions yet. The first change saves one.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Saved</th>
                <th scope="col">Before</th>
                <th scope="col">Request</th>
                <th scope="col">Changed keys</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {history.data.versions.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap">
                    <div>{formatDateTime(v.createdAt)}</div>
                    <div className="font-mono text-xs text-muted">{v.id}</div>
                  </td>
                  <td>{actionLabel(v.action)}</td>
                  <td className="font-mono text-xs" title={v.requestId}>
                    {shortId(v.requestId)}
                  </td>
                  <td className="max-w-xs">
                    <div
                      className="truncate font-mono text-xs"
                      title={v.paths.length > 0 ? v.paths.join(', ') : undefined}
                    >
                      {v.paths.length > 0 ? v.paths.join(', ') : '—'}
                    </div>
                    {v.note !== undefined && (
                      <div className="truncate text-xs text-muted" title={v.note}>
                        {v.note}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-expanded={compare === v.id}
                        onClick={() => {
                          setCompare(compare === v.id ? null : v.id);
                        }}
                      >
                        {compare === v.id ? 'Hide comparison' : 'Compare with live'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => {
                          onRollback(v);
                        }}
                      >
                        Roll back…
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {compare !== null && (
        <Card title={`Version ${compare} compared with the live file`}>
          <ConfigVersionDiff id={compare} live={live} />
        </Card>
      )}
    </div>
  );
}

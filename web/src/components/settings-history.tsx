import { useState } from 'react';
import { formatDateTime } from '../lib/format';
import type { ConfigVersion, ConfigView } from '../lib/settings';
import { useConfigHistory, useConfigVersion } from '../lib/settings-queries';
import { actionLabel, shortId } from './admin-requests';
import { FileDiffView } from './diff-view';
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';

/** One saved version compared with the live file (red: live now, green: the version). */
export function ConfigVersionDiff({
  id,
  live,
}: {
  id: string;
  live: Pick<ConfigView, 'file' | 'text'>;
}) {
  const q = useConfigVersion(id);
  if (q.isPending)
    return <SkeletonRows rows={2} lines={2} card={false} label="Loading the version" />;
  if (q.isError) return <LoadFailed what="The version" error={q.error} />;
  if (q.data.text === live.text)
    return <p className="y-m">This version is identical to the live file.</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="y-m">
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
    <section className="y-sec" aria-label="Saved versions">
      <p className="y-m">
        Every change saves the file as it was before, so it can be restored. A rollback restores a
        version exactly, comments included. The file before the rollback is saved too, so a rollback
        can be undone.
      </p>
      {history.isPending ? (
        <SkeletonRows rows={3} lines={2} tight label="Loading the saved versions" />
      ) : history.isError ? (
        <LoadFailed
          what="The saved versions"
          error={history.error}
          onRetry={() => void history.refetch()}
        />
      ) : history.data.versions.length === 0 ? (
        <EmptyCard title="No saved versions yet">The first change you apply saves one.</EmptyCard>
      ) : (
        <ul className="y-card" aria-label="Versions">
          {history.data.versions.map((v) => (
            <li key={v.id} className="y-row" data-tight="true">
              <div className="y-rt">
                <span className="y-t">
                  Before: {actionLabel(v.action)}
                  {v.paths.length > 0 && (
                    <span className="font-mono text-[12.5px] font-normal text-muted">
                      {' '}
                      · {v.paths.join(', ')}
                    </span>
                  )}
                </span>
                <span className="y-d whitespace-nowrap">{formatDateTime(v.createdAt)}</span>
              </div>
              {v.note !== undefined && <p className="y-m">{v.note}</p>}
              <p className="y-d y-dots flex flex-wrap gap-x-2">
                <span className="font-mono">{v.id}</span>
                <span className="font-mono" title={v.requestId}>
                  request {shortId(v.requestId)}
                </span>
              </p>
              <div className="y-acts">
                <button
                  type="button"
                  className="y-btn"
                  aria-expanded={compare === v.id}
                  onClick={() => {
                    setCompare(compare === v.id ? null : v.id);
                  }}
                >
                  {compare === v.id ? 'Hide comparison' : 'Compare with live'}
                </button>
                <button
                  type="button"
                  className="y-btn"
                  disabled={busy}
                  onClick={() => {
                    onRollback(v);
                  }}
                >
                  Go back to before this…
                </button>
              </div>
              {compare === v.id && (
                <div className="mt-2">
                  <ConfigVersionDiff id={v.id} live={live} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

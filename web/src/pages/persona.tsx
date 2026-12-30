import { useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { RequestsPanel } from '../components/admin-requests';
import { PersonaEditor } from '../components/persona-editor';
import { PersonaEpochPanel } from '../components/persona-epoch';
import { PersonaHistory } from '../components/persona-history';
import { Avatar } from '../components/kit/chips';
import { LoadFailed, SkeletonRows } from '../components/kit/states';
import { formatDateTime } from '../lib/format';
import { isDraftDirty, usePersonaDraft } from '../lib/persona-draft';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { useLivePersona, usePersonaHistory } from '../lib/persona-queries';
import { shortDate } from '../lib/time';

const TABS = [
  { id: 'editor', label: 'Editor' },
  { id: 'history', label: 'History' },
  { id: 'epoch', label: 'Clean start' },
  { id: 'requests', label: 'Requests' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** The live persona at a glance: her name, the active clean start, files and versions. */
export function LivePersonaCard() {
  const name = usePersonaName();
  const status = useStatus();
  const live = useLivePersona();
  const history = usePersonaHistory();
  const epoch = status.data?.persona?.epoch;
  const versions = history.data?.versions ?? [];
  const last = versions[0];
  const rollbacks = versions.filter((v) => v.action === 'persona_rollback').length;
  return (
    <section className="y-sec" aria-label="Live persona">
      <h2 className="y-h2">Live now</h2>
      <div className="y-card">
        <div className="y-now">
          <Avatar name={name} size="md" />
          <div>
            <p className="y-t truncate">{name}</p>
            <p className="y-d">
              {status.data?.persona === undefined
                ? 'clean starts need a newer yuki-core'
                : epoch === null || epoch === undefined
                  ? 'no clean start yet'
                  : `clean start since ${shortDate(Date.parse(epoch.startedAt))}`}
            </p>
          </div>
        </div>
        <dl className="y-kv border-t border-line px-4 py-3" data-num="true">
          <dt>Files</dt>
          <dd>{live.data?.files.length ?? '—'}</dd>
          <dt>Last applied</dt>
          <dd>
            {last !== undefined ? (
              <time dateTime={last.createdAt} title={formatDateTime(last.createdAt)}>
                {shortDate(Date.parse(last.createdAt))}
              </time>
            ) : (
              '—'
            )}
          </dd>
          <dt>Saved versions</dt>
          <dd>{history.data !== undefined ? versions.length : '—'}</dd>
          <dt>Rollbacks</dt>
          <dd>{history.data !== undefined ? rollbacks : '—'}</dd>
        </dl>
      </div>
    </section>
  );
}

/**
 * Persona: edit the files with a diff review, apply with TOTP, history and rollback, the clean
 * start, requests.
 */
export function PersonaPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: TabId = raw === 'history' || raw === 'requests' || raw === 'epoch' ? raw : 'editor';
  const name = usePersonaName();
  const live = useLivePersona();
  const status = useStatus();
  const draft = usePersonaDraft();
  const dirty = isDraftDirty(draft);
  const epoch = status.data?.persona?.epoch;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (id: TabId): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === 'editor') next.delete('tab');
        else next.set('tab', id);
        return next;
      },
      { replace: true },
    );
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + TABS.length) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[next];
    if (t === undefined) return;
    select(t.id);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Persona</h1>
          <p className="y-sub">
            The files that make {name} who she is
            {epoch !== null && epoch !== undefined
              ? `, since the clean start of ${shortDate(Date.parse(epoch.startedAt))}`
              : ''}
            . A change goes to the server as a request: root checks it again, saves the current
            version, installs it and restarts {name}.
          </p>
        </div>
        {tab !== 'epoch' && (
          <div className="y-tools">
            <button
              type="button"
              className="y-btn"
              data-variant="danger"
              onClick={() => {
                select('epoch');
              }}
            >
              Clean start
            </button>
          </div>
        )}
      </div>
      <div role="tablist" aria-label="Persona" onKeyDown={onKey} className="y-tabs">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`persona-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`persona-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => {
              select(t.id);
            }}
            className="y-tab"
          >
            {t.label}
            {t.id === 'editor' && dirty && <i>edited</i>}
          </button>
        ))}
      </div>
      {/* The live persona card sits beside the editor only: the other tabs need the full width. */}
      <div className={tab === 'editor' ? 'y-two' : 'flex flex-col'}>
        <div
          role="tabpanel"
          id={`persona-panel-${tab}`}
          aria-labelledby={`persona-tab-${tab}`}
          className="min-w-0"
        >
          {tab === 'requests' ? (
            <RequestsPanel />
          ) : tab === 'epoch' ? (
            <PersonaEpochPanel />
          ) : live.isPending ? (
            <SkeletonRows rows={4} lines={2} label="Loading the persona" />
          ) : live.isError ? (
            <LoadFailed
              what="The character files"
              error={live.error}
              onRetry={() => void live.refetch()}
            />
          ) : tab === 'history' ? (
            <PersonaHistory live={live.data} />
          ) : (
            <PersonaEditor live={live.data} reloadLive={async () => (await live.refetch()).data} />
          )}
        </div>
        {tab === 'editor' && (
          <aside>
            <LivePersonaCard />
          </aside>
        )}
      </div>
    </div>
  );
}

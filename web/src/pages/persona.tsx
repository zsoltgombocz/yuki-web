import { useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { RequestsPanel } from '../components/admin-requests';
import { PersonaEditor } from '../components/persona-editor';
import { PersonaEpochPanel } from '../components/persona-epoch';
import { PersonaHistory } from '../components/persona-history';
import { Avatar } from '../components/kit/chips';
import { ErrorState } from '../components/ui';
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
    <section className="y-card p-4" aria-label="Live persona">
      <h2 className="y-section-label">Live persona</h2>
      <div className="mt-3 flex items-center gap-3">
        <Avatar name={name} size="md" />
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold">{name}</div>
          <div className="text-[12px] text-muted">
            {status.data?.persona === undefined
              ? 'clean starts need a newer yuki-core'
              : epoch === null || epoch === undefined
                ? 'no clean start yet'
                : `clean start since ${shortDate(Date.parse(epoch.startedAt))}`}
          </div>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
        <dt className="text-muted">Files</dt>
        <dd className="text-right tabular-nums">{live.data?.files.length ?? '—'}</dd>
        <dt className="text-muted">Last applied</dt>
        <dd className="text-right">
          {last !== undefined ? (
            <time dateTime={last.createdAt} title={formatDateTime(last.createdAt)}>
              {shortDate(Date.parse(last.createdAt))}
            </time>
          ) : (
            '—'
          )}
        </dd>
        <dt className="text-muted">Saved versions</dt>
        <dd className="text-right tabular-nums">
          {history.data !== undefined ? versions.length : '—'}
        </dd>
        <dt className="text-muted">Rollbacks</dt>
        <dd className="text-right tabular-nums">{history.data !== undefined ? rollbacks : '—'}</dd>
      </dl>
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
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Persona</h1>
        <p className="mt-0.5 text-[13px] text-muted">
          {name}
          {epoch !== null && epoch !== undefined
            ? ` · clean start of ${shortDate(Date.parse(epoch.startedAt))}`
            : ''}
          {dirty ? ' · edits that are not live yet' : ''} · changes go to the server as a request:
          root checks them again, saves the current version, installs them and restarts {name}
        </p>
      </div>
      <div
        role="tablist"
        aria-label="Persona"
        onKeyDown={onKey}
        className="flex gap-1 border-b border-line"
      >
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
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] font-medium transition-colors ${
              tab === t.id ? 'border-brand text-fg' : 'border-transparent text-muted hover:text-fg'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* The live persona card sits beside the editor only: the other tabs need the full width. */}
      <div
        className={`grid items-start gap-5 ${tab === 'editor' ? 'xl:grid-cols-[minmax(0,1fr)_17rem]' : ''}`}
      >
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
            <div className="y-skeleton h-64 w-full" aria-label="Loading the persona" />
          ) : live.isError ? (
            <ErrorState error={live.error} onRetry={() => void live.refetch()} />
          ) : tab === 'history' ? (
            <PersonaHistory live={live.data} />
          ) : (
            <PersonaEditor live={live.data} reloadLive={async () => (await live.refetch()).data} />
          )}
        </div>
        {tab === 'editor' && (
          <aside className="order-first xl:order-none">
            <LivePersonaCard />
          </aside>
        )}
      </div>
    </div>
  );
}

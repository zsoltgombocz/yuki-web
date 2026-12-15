import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { RequestsTable, RequestTracker } from '../components/admin-requests';
import { PersonaEditor } from '../components/persona-editor';
import { PersonaHistory } from '../components/persona-history';
import { Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { getJson } from '../lib/api';
import { adminRequestListSchema } from '../lib/persona';
import { personaKeys, useLivePersona } from '../lib/persona-queries';

const TABS = [
  { id: 'editor', label: 'Editor' },
  { id: 'history', label: 'History' },
  { id: 'requests', label: 'Requests' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Recent admin requests with their status; one can be opened for details. */
function RequestsPanel() {
  const [selected, setSelected] = useState<string | null>(null);
  const q = useQuery({
    queryKey: personaKeys.requests,
    queryFn: ({ signal }) => getJson('/admin/requests', adminRequestListSchema, {}, signal),
    refetchInterval: (query) =>
      query.state.data?.items.some((r) => r.status === 'pending') === true ? 5_000 : false,
  });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0) return <EmptyState>No admin requests yet.</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      <RequestsTable
        items={q.data.items}
        selected={selected}
        onSelect={(id) => {
          setSelected(selected === id ? null : id);
        }}
      />
      {selected !== null && (
        <Card title="Request details">
          <RequestTracker id={selected} />
        </Card>
      )}
    </div>
  );
}

/** Persona: edit the files with a diff review, apply with TOTP, history and rollback, requests. */
export function PersonaPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: TabId = raw === 'history' || raw === 'requests' ? raw : 'editor';
  const live = useLivePersona();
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
    <>
      <PageHeader
        title="Persona"
        description="Yuki's character and rules files. Changes go to the server as a request: root checks them again, saves the current version, installs them and restarts Yuki."
      />
      <div
        role="tablist"
        aria-label="Persona"
        onKeyDown={onKey}
        className="mb-4 flex gap-1 border-b border-zinc-200 dark:border-zinc-800"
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
            className={`-mb-px border-b-2 px-3 py-2 font-medium ${
              tab === t.id
                ? 'border-accent-600 text-accent-700 dark:border-accent-400 dark:text-accent-200'
                : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`persona-panel-${tab}`} aria-labelledby={`persona-tab-${tab}`}>
        {tab === 'requests' ? (
          <RequestsPanel />
        ) : live.isPending ? (
          <Spinner />
        ) : live.isError ? (
          <ErrorState error={live.error} onRetry={() => void live.refetch()} />
        ) : tab === 'history' ? (
          <PersonaHistory live={live.data} />
        ) : (
          <PersonaEditor live={live.data} reloadLive={async () => (await live.refetch()).data} />
        )}
      </div>
    </>
  );
}

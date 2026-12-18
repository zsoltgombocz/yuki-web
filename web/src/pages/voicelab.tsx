import { useQuery } from '@tanstack/react-query';
import { useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { NewRunPanel } from '../components/voicelab-new-run';
import { VoicelabRunsTable } from '../components/voicelab-results';
import { EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { getJson } from '../lib/api';
import { voicelabKeys, voicelabRunsSchema } from '../lib/voicelab';
import { usePersonaName } from '../lib/persona-name';

const TABS = [
  { id: 'new', label: 'New run' },
  { id: 'runs', label: 'Runs' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** The recent runs; polls while one waits or runs. */
function RunsPanel() {
  const runs = useQuery({
    queryKey: voicelabKeys.runs,
    queryFn: ({ signal }) => getJson('/admin/voicelab/runs', voicelabRunsSchema, {}, signal),
    refetchInterval: (q) =>
      q.state.data?.items.some((r) => r.status === 'pending' || r.status === 'running') === true
        ? 10_000
        : false,
  });
  if (runs.isPending) return <Spinner />;
  if (runs.isError) return <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />;
  if (runs.data.items.length === 0) return <EmptyState>No voicelab runs yet.</EmptyState>;
  return (
    <div className="overflow-x-auto">
      <VoicelabRunsTable items={runs.data.items} />
    </div>
  );
}

/**
 * Voicelab: replay a day of your DM with chosen model variants, rate the replies blind, then see
 * which variant did best. The new-run form stays mounted while the Runs tab is open, so its
 * fields and estimate are kept.
 */
export function VoicelabPage() {
  const [params, setParams] = useSearchParams();
  const tab: TabId = params.get('tab') === 'runs' ? 'runs' : 'new';
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const name = usePersonaName();

  const select = (id: TabId): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === 'new') next.delete('tab');
        else next.set('tab', id);
        return next;
      },
      { replace: true },
    );
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowLeft'
        ? (i + 1) % TABS.length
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
        title="Voicelab"
        description={`Replay a day of your DM with ${name} through other models or an edited persona, rate the replies without knowing which is which, and see which variant did best. Runs cost real money, up to the spend cap you set.`}
      />
      <div
        role="tablist"
        aria-label="Voicelab"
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
            id={`voicelab-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`voicelab-panel-${t.id}`}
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
      <div
        role="tabpanel"
        id="voicelab-panel-new"
        aria-labelledby="voicelab-tab-new"
        hidden={tab !== 'new'}
      >
        <NewRunPanel />
      </div>
      {tab === 'runs' && (
        <div role="tabpanel" id="voicelab-panel-runs" aria-labelledby="voicelab-tab-runs">
          <RunsPanel />
        </div>
      )}
    </>
  );
}

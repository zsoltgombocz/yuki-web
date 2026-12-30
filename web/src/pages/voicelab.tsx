import { useQuery } from '@tanstack/react-query';
import { useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { NewRunPanel } from '../components/voicelab-new-run';
import { VoicelabRunsTable, VoicelabSteps } from '../components/voicelab-results';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { PageHeader } from '../components/ui';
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
  if (runs.isPending) return <SkeletonRows rows={3} label="Loading the runs" />;
  if (runs.isError)
    return <LoadFailed what="The runs" error={runs.error} onRetry={() => void runs.refetch()} />;
  if (runs.data.items.length === 0)
    return (
      <EmptyCard title="No runs yet">
        Start one under New run: choose a day, the variants and a spend cap.
      </EmptyCard>
    );
  return (
    <div className="y-card overflow-x-auto">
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
    <div className="y-page">
      <PageHeader
        title="Voicelab"
        description={`Replay a day of your DM with ${name} through other models or an edited persona, rate the replies without knowing which is which, and see which variant did best. Runs cost real money, up to the spend cap you set.`}
      />
      <VoicelabSteps step={1} />
      <div role="tablist" aria-label="Voicelab" onKeyDown={onKey} className="y-tabs -mt-2">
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
            className="y-tab"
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
    </div>
  );
}

import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { RatePanel } from '../components/voicelab-rate';
import { ResultsView } from '../components/voicelab-results';
import { ErrorState, PageHeader, Spinner } from '../components/ui';
import { ApiError, getJson } from '../lib/api';
import { voicelabKeys, voicelabResultsSchema } from '../lib/voicelab';

/** The unblinded results; the server refuses them until every situation is rated. */
function ResultsPanel({ runId }: { runId: string }) {
  const results = useQuery({
    queryKey: voicelabKeys.results(runId),
    queryFn: ({ signal }) =>
      getJson(
        `/admin/voicelab/runs/${encodeURIComponent(runId)}/results`,
        voicelabResultsSchema,
        {},
        signal,
      ),
    retry: false,
    staleTime: 0,
  });
  if (results.isPending) return <Spinner />;
  if (results.isError) {
    if (results.error instanceof ApiError && results.error.code === 'not_rated')
      return (
        <div className="flex flex-col items-start gap-3">
          <p>{results.error.message}</p>
          <p className="text-zinc-600 dark:text-zinc-400">
            The variants stay hidden until every situation is ranked, so knowing them cannot steer
            the ranking.
          </p>
          <Link to={`/voicelab/runs/${encodeURIComponent(runId)}`} className="btn btn-primary">
            Continue rating
          </Link>
        </div>
      );
    return <ErrorState error={results.error} onRetry={() => void results.refetch()} />;
  }
  return <ResultsView results={results.data} />;
}

/** One voicelab run: rate it blind, then its results. */
export function VoicelabRunPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const view = params.get('view') === 'results' ? 'results' : 'rate';
  const base = `/voicelab/runs/${encodeURIComponent(id)}`;
  const tab = (to: string, label: string, active: boolean) => (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`-mb-px border-b-2 px-3 py-2 font-medium ${
        active
          ? 'border-accent-600 text-accent-700 dark:border-accent-400 dark:text-accent-200'
          : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
      }`}
    >
      {label}
    </Link>
  );
  return (
    <>
      <PageHeader
        title="Voicelab run"
        description="Rank the replies of each situation from best to worst. The labels hide which variant wrote which reply until every situation is rated."
        actions={
          <Link to="/voicelab?tab=runs" className="btn">
            All runs
          </Link>
        }
      />
      <nav
        aria-label="Run"
        className="mb-4 flex gap-1 border-b border-zinc-200 dark:border-zinc-800"
      >
        {tab(base, 'Rate', view === 'rate')}
        {tab(`${base}?view=results`, 'Results', view === 'results')}
      </nav>
      {view === 'results' ? <ResultsPanel runId={id} /> : <RatePanel runId={id} />}
    </>
  );
}

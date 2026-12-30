import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { RatePanel } from '../components/voicelab-rate';
import { ResultsView, VoicelabSteps } from '../components/voicelab-results';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { PageHeader } from '../components/ui';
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
  if (results.isPending) return <SkeletonRows rows={3} label="Loading the results" />;
  if (results.isError) {
    if (results.error instanceof ApiError && results.error.code === 'not_rated')
      return (
        <EmptyCard
          title={results.error.message}
          action={
            <Link
              to={`/voicelab/runs/${encodeURIComponent(runId)}`}
              className="y-btn"
              data-variant="primary"
            >
              Continue rating
            </Link>
          }
        >
          The variants stay hidden until every situation is ranked, so knowing them cannot steer the
          ranking.
        </EmptyCard>
      );
    return (
      <LoadFailed what="The results" error={results.error} onRetry={() => void results.refetch()} />
    );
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
    <Link to={to} aria-current={active ? 'page' : undefined} className="y-tab">
      {label}
    </Link>
  );
  return (
    <div className="y-page">
      <PageHeader
        title="Voicelab run"
        description="Rank the replies of each situation from best to worst. The labels hide which variant wrote which reply until every situation is rated."
        actions={
          <Link to="/voicelab?tab=runs" className="y-btn">
            All runs
          </Link>
        }
      />
      <VoicelabSteps step={view === 'results' ? 3 : 2} />
      <nav aria-label="Run" className="y-tabs -mt-2">
        {tab(base, 'Rate', view === 'rate')}
        {tab(`${base}?view=results`, 'Results', view === 'results')}
      </nav>
      {view === 'results' ? <ResultsPanel runId={id} /> : <RatePanel runId={id} />}
    </div>
  );
}

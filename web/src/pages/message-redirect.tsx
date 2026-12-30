import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { runPath } from '../components/turns';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { PageHeader } from '../components/ui';
import { ApiError, getJson } from '../lib/api';
import { messageRunSchema } from '../lib/schemas';

/** `/messages/{discordMessageId}`: resolves the run behind a message and opens it. */
export function MessageRedirectPage() {
  const id = useParams().id ?? '';
  const q = useQuery({
    queryKey: ['message-run', id],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/messages/${encodeURIComponent(id)}/run`, messageRunSchema, {}, signal),
    retry: false,
  });
  if (q.isPending)
    return (
      <div className="y-page">
        <PageHeader title="Message" />
        <SkeletonRows rows={1} label="Finding the run for this message" />
      </div>
    );
  if (q.isError) {
    return (
      <div className="y-page">
        <PageHeader title="Message" />
        {q.error instanceof ApiError && q.error.status === 404 ? (
          <EmptyCard title="No run for this message">No run is known for message {id}.</EmptyCard>
        ) : (
          <LoadFailed what="The run" error={q.error} onRetry={() => void q.refetch()} />
        )}
      </div>
    );
  }
  return <Navigate to={runPath(q.data.runId)} replace />;
}

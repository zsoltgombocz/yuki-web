import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { runPath } from '../components/turns';
import { EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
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
  if (q.isPending) return <Spinner label="Finding the run for this message" />;
  if (q.isError) {
    return (
      <>
        <PageHeader title="Message" />
        {q.error instanceof ApiError && q.error.status === 404 ? (
          <EmptyState>No run is known for message {id}.</EmptyState>
        ) : (
          <ErrorState error={q.error} />
        )}
      </>
    );
  }
  return <Navigate to={runPath(q.data.runId)} replace />;
}

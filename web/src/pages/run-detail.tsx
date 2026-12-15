import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ActivityList } from '../components/activity';
import { LogList } from '../components/log-list';
import { LlmCallsTable, MessagesList, RunSummaryView, ToolCallsList } from '../components/run-view';
import { TraceView } from '../components/trace-view';
import { Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { ApiError, getJson } from '../lib/api';
import {
  activityEntrySchema,
  logEventSchema,
  pageSchema,
  runDetailSchema,
  traceSchema,
} from '../lib/schemas';

const SECTIONS = [
  ['summary', 'Summary'],
  ['messages', 'Messages'],
  ['trace', 'Trace'],
  ['model-calls', 'Model calls'],
  ['tool-calls', 'Tool calls'],
  ['logs', 'Logs'],
  ['activity', 'Activity'],
] as const;

/** One run: summary, messages, trace layer by layer, its log lines and activity lines. */
export function RunDetailPage() {
  const id = useParams().id ?? '';
  const path = `/api/v1/runs/${encodeURIComponent(id)}`;
  const detail = useQuery({
    queryKey: ['run', id],
    queryFn: ({ signal }) => getJson(path, runDetailSchema, {}, signal),
  });
  const hasTrace = detail.data?.run.hasTrace === true;
  const trace = useQuery({
    queryKey: ['trace', id],
    queryFn: ({ signal }) => getJson(`${path}/trace`, traceSchema, {}, signal),
    enabled: hasTrace,
    retry: false,
  });
  const logs = useQuery({
    queryKey: ['run-logs', id],
    queryFn: ({ signal }) =>
      getJson(
        '/api/v1/logs',
        pageSchema(logEventSchema),
        { run_id: id, limit: 200, level: 'trace' },
        signal,
      ),
    enabled: detail.isSuccess,
  });
  const activity = useQuery({
    queryKey: ['run-activity', id],
    queryFn: ({ signal }) =>
      getJson(
        '/api/v1/activity-log',
        pageSchema(activityEntrySchema),
        { run_id: id, limit: 200 },
        signal,
      ),
    enabled: detail.isSuccess,
  });

  if (detail.isPending) return <Spinner label="Loading run" />;
  if (detail.isError) {
    return (
      <>
        <PageHeader title="Run" />
        {detail.error instanceof ApiError && detail.error.status === 404 ? (
          <EmptyState>No run with this id.</EmptyState>
        ) : (
          <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
        )}
      </>
    );
  }
  const d = detail.data;
  return (
    <>
      <PageHeader
        title={`${d.run.kind} run`}
        description={
          <span>
            {d.run.laneName}
            {d.run.person !== null ? ` · ${d.run.person}` : ''}
          </span>
        }
        actions={
          <Link to="/runs" className="btn">
            All runs
          </Link>
        }
      />
      <nav
        aria-label="Sections"
        className="sticky top-14 z-[5] -mx-1 mb-4 flex gap-1 overflow-x-auto bg-zinc-50/90 px-1 py-2 backdrop-blur dark:bg-zinc-950/90"
      >
        {SECTIONS.map(([sid, label]) => (
          <a
            key={sid}
            href={`#${sid}`}
            className="rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap text-zinc-600 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        <div id="summary" className="scroll-mt-28">
          <Card title="Summary">
            <RunSummaryView detail={d} />
          </Card>
        </div>
        <div id="messages" className="scroll-mt-28">
          <Card title="Messages">
            <MessagesList messages={d.messages} />
          </Card>
        </div>
        <div id="trace" className="scroll-mt-28">
          <Card title="Trace">
            {!hasTrace ? (
              <p className="text-zinc-500">No trace for this run (traces off, or expired).</p>
            ) : trace.isPending ? (
              <Spinner label="Loading trace" />
            ) : trace.isError ? (
              <ErrorState error={trace.error} onRetry={() => void trace.refetch()} />
            ) : (
              <TraceView trace={trace.data} />
            )}
          </Card>
        </div>
        <div id="model-calls" className="scroll-mt-28">
          <Card title="Model calls">
            <LlmCallsTable calls={d.llmCalls} />
          </Card>
        </div>
        <div id="tool-calls" className="scroll-mt-28">
          <Card title="Tool calls">
            <ToolCallsList calls={d.toolCalls} />
          </Card>
        </div>
        <div id="logs" className="scroll-mt-28">
          <Card
            title="Log lines"
            actions={
              <Link
                to={`/logs?run_id=${encodeURIComponent(id)}`}
                className="text-xs text-accent-700 hover:underline dark:text-accent-300"
              >
                Open in Logs
              </Link>
            }
          >
            {logs.isPending ? (
              <Spinner />
            ) : logs.isError ? (
              <ErrorState error={logs.error} />
            ) : logs.data.items.length === 0 ? (
              <p className="text-zinc-500">No log lines.</p>
            ) : (
              <LogList items={logs.data.items} />
            )}
          </Card>
        </div>
        <div id="activity" className="scroll-mt-28">
          <Card title="Activity lines">
            {activity.isPending ? (
              <Spinner />
            ) : activity.isError ? (
              <ErrorState error={activity.error} />
            ) : activity.data.items.length === 0 ? (
              <p className="text-zinc-500">No activity lines.</p>
            ) : (
              <ActivityList items={activity.data.items} />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

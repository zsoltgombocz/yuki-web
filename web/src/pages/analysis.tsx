import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AnalysisView } from '../components/analysis-view';
import { Segmented } from '../components/kit/controls';
import { EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import {
  analysisErrorMessage,
  analysisKeys,
  analysisPresets,
  analysisProblem,
  analysisSchema,
  isAnalysisUnsupported,
  type AnalysisPreset,
} from '../lib/analysis';
import { getJson } from '../lib/api';
import { browserClock } from '../lib/clock';
import { inclusiveDays } from '../lib/export';
import { localDay } from '../lib/format';
import { mindExportRange } from '../lib/mind-export';
import { useStatus } from '../lib/persona-name';

/**
 * Analysis: what her inner life did over a range of local days, read from the core (it changes
 * nothing). Warnings come first; then the days, topics, repeating thoughts, curiosities and
 * promises. An older core without the analysis gets a note to update.
 */
export function AnalysisPage() {
  const now = browserClock.now();
  const today = localDay(new Date(now));
  const epochStart = useStatus().data?.persona?.epoch?.startedAt ?? null;
  const [preset, setPreset] = useState<AnalysisPreset>('7d');
  const [range, setRange] = useState(() => mindExportRange('7d', now));
  const { from, to } = range;
  const problem = analysisProblem(from, to, today);
  const query = useQuery({
    queryKey: analysisKeys.range(from, to),
    queryFn: ({ signal }) =>
      getJson(
        '/api/v1/analysis',
        analysisSchema,
        { from, to: to === from ? undefined : to },
        signal,
      ),
    enabled: problem === null,
    retry: (count, e) => !isAnalysisUnsupported(e) && count < 2,
    staleTime: 60_000,
  });
  const days = problem === null ? inclusiveDays(from, to) : 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Analysis"
        description="Is her inner life healthy? The core reads what she thought, researched and spent over a range of days, and says what stands out. Read only."
      />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<AnalysisPreset>
          label="Days to analyse"
          value={preset}
          options={analysisPresets(epochStart)}
          onChange={(v) => {
            setPreset(v);
            if (v !== 'custom') setRange(mindExportRange(v, browserClock.now(), epochStart));
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="First day"
            className="y-control px-2"
            value={from}
            max={today}
            onChange={(e) => {
              setPreset('custom');
              setRange((r) => ({ ...r, from: e.target.value }));
            }}
          />
          <span className="text-subtle">–</span>
          <input
            type="date"
            aria-label="Last day"
            className="y-control px-2"
            value={to}
            max={today}
            onChange={(e) => {
              setPreset('custom');
              setRange((r) => ({ ...r, to: e.target.value }));
            }}
          />
          {problem === null ? (
            <span className="text-[12.5px] text-muted tabular-nums">
              {days === 1 ? '1 day' : `${days} days`}
            </span>
          ) : (
            <span role="alert" className="text-[12.5px] text-bad-fg">
              {problem}
            </span>
          )}
        </div>
      </div>
      {problem !== null ? null : query.isPending ? (
        <Spinner label="Analysing" />
      ) : query.isError ? (
        isAnalysisUnsupported(query.error) ? (
          <EmptyState>{analysisErrorMessage(query.error)}</EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : (
        <AnalysisView analysis={query.data} />
      )}
    </div>
  );
}

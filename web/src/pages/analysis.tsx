import { useNow } from '../lib/shell-data';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AnalysisView } from '../components/analysis-view';
import { Segmented } from '../components/kit/controls';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { PageHeader } from '../components/ui';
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
  const now = useNow();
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
    <div className="y-page">
      <PageHeader
        title="Analysis"
        description="Is her inner life healthy? The core reads what she thought, researched and spent over a range of days, and says what stands out. Read only."
        actions={
          <>
            <span className="y-seg-scroll">
              <Segmented<AnalysisPreset>
                label="Days to analyse"
                value={preset}
                options={analysisPresets(epochStart)}
                onChange={(v) => {
                  setPreset(v);
                  if (v !== 'custom') setRange(mindExportRange(v, browserClock.now(), epochStart));
                }}
              />
            </span>
            <span className="flex flex-wrap items-center gap-2">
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
              {problem === null && (
                <span className="y-d tabular-nums">{days === 1 ? '1 day' : `${days} days`}</span>
              )}
            </span>
          </>
        }
      />
      {problem !== null ? (
        <p role="alert" className="y-request" data-tone="bad">
          <span className="y-request-dot" aria-hidden="true" />
          <span>{problem}</span>
        </p>
      ) : query.isPending ? (
        <>
          <section className="y-sec" aria-label="Worth your attention">
            <h2 className="y-h2">Worth your attention</h2>
            <SkeletonRows rows={2} label="Analysing" />
          </section>
          <section className="y-sec" aria-label="Overview">
            <h2 className="y-h2">Overview</h2>
            <SkeletonRows rows={4} lines={1} tight label="Loading the numbers" />
          </section>
        </>
      ) : query.isError ? (
        isAnalysisUnsupported(query.error) ? (
          <EmptyCard title="Not available on this core">
            {analysisErrorMessage(query.error)}
          </EmptyCard>
        ) : (
          <LoadFailed
            what="The analysis"
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        )
      ) : (
        <AnalysisView analysis={query.data} />
      )}
    </div>
  );
}

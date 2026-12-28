import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getJson } from '../lib/api';
import { isRouteUnsupported, retryUnlessUnsupported } from '../lib/core-support';
import {
  dueWords,
  mind2Keys,
  personNowPath,
  personNowSchema,
  situationTime,
  staleReason,
  whenWords,
  type MindNodeItem,
  type PersonNow,
} from '../lib/mind2';
import { nodeHref } from './monitor-kit';
import { StatusBadge } from './kit/status-badge';
import { ErrorState } from './ui';

/*
 * A person's "Now" card: what is live between her and them (commitments, finished work, their
 * situations, open asks, facts and her impression), from `GET /people/{id}/now`. A core without
 * the route shows nothing. Titles are the model's: rendered as text.
 */

function Row({ n, now, line }: { n: MindNodeItem; now: number; line?: string }) {
  const stale = staleReason(n, now);
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
      <Link to={nodeHref(n.id, n.type)} className="break-words">
        {n.title}
      </Link>
      <StatusBadge word={n.status} label={n.status.replaceAll('_', ' ')} />
      {line !== undefined && line !== '' && <span className="text-[12px] text-muted">{line}</span>}
      {stale !== null && <span className="text-[12px] font-semibold text-warn-fg">{stale}</span>}
    </li>
  );
}

function Section({
  title,
  items,
  now,
  line,
}: {
  title: string;
  items: readonly MindNodeItem[];
  now: number;
  line?: (n: MindNodeItem) => string;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="mb-1 text-[12px] font-semibold text-muted">
        {title} <span className="font-normal tabular-nums">{items.length}</span>
      </h3>
      <ul className="flex flex-col gap-1">
        {items.map((n) => (
          <Row key={n.id} n={n} now={now} {...(line !== undefined ? { line: line(n) } : {})} />
        ))}
      </ul>
    </div>
  );
}

/** The card's body for a loaded "now". */
export function PersonNowView({ data, now }: { data: PersonNow; now: number }) {
  const empty =
    data.commitments.length +
      data.deliverables.length +
      data.situations.length +
      data.asks.length +
      data.facts.length ===
      0 && data.impression === null;
  return (
    <section className="y-card mb-4 p-4" aria-label="Now">
      <header className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="y-card-title">Now</h2>
        {data.lastContactAt !== null && (
          <span className="text-[12px] text-muted">
            last talked {whenWords(data.lastContactAt, now)}
          </span>
        )}
      </header>
      {empty ? (
        <p className="text-[13px] text-muted">Nothing is live between them right now.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {data.impression !== null && (
            <p className="text-[13px] italic">{data.impression.title}</p>
          )}
          <Section
            title="Commitments"
            items={data.commitments}
            now={now}
            line={(n) => dueWords(n.dueAt, now)}
          />
          <Section title="Finished work" items={data.deliverables} now={now} />
          <Section
            title="Their situations"
            items={data.situations}
            now={now}
            line={(n) => situationTime(n, now)}
          />
          <Section title="Open asks" items={data.asks} now={now} />
          <Section title="Facts" items={data.facts} now={now} />
        </div>
      )}
    </section>
  );
}

/** The "Now" card of one person, read from the core. */
export function PersonNowCard({ id, now }: { id: string; now: number }) {
  const q = useQuery({
    queryKey: mind2Keys.personNow(id),
    queryFn: ({ signal }) => getJson(personNowPath(id), personNowSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  if (q.isPending) return <div className="y-skeleton mb-4 h-24 w-full" />;
  if (q.isError) {
    if (isRouteUnsupported(q.error)) return null;
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }
  return <PersonNowView data={q.data} now={now} />;
}

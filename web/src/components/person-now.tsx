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
import { LoadFailed, SkeletonRows } from './kit/states';

/*
 * A person's "Now" section: what is live between her and them (commitments, finished work, their
 * situations, open asks, facts and her impression), from `GET /people/{id}/now`. A core without
 * the route shows nothing. Titles are the model's: rendered as text.
 */

function Row({ n, now, line }: { n: MindNodeItem; now: number; line?: string }) {
  const stale = staleReason(n, now);
  return (
    <div className="y-row" data-tight="true">
      <div className="y-rt">
        <Link to={nodeHref(n.id, n.type)} className="y-t text-[13.5px]">
          {n.title}
        </Link>
        {stale !== null ? (
          <span className="y-badge" data-tone="warn">
            {stale}
          </span>
        ) : (
          <StatusBadge word={n.status} label={n.status.replaceAll('_', ' ')} />
        )}
      </div>
      {line !== undefined && line !== '' && line !== stale && <p className="y-d">{line}</p>}
    </div>
  );
}

function Group({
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
    <div aria-label={title}>
      <p className="y-grp">
        {title} <span className="tabular-nums">{items.length}</span>
      </p>
      {items.map((n) => (
        <Row key={n.id} n={n} now={now} {...(line !== undefined ? { line: line(n) } : {})} />
      ))}
    </div>
  );
}

/** The section's body for a loaded "now". */
export function PersonNowView({ data, now }: { data: PersonNow; now: number }) {
  const listed =
    data.commitments.length +
    data.deliverables.length +
    data.situations.length +
    data.asks.length +
    data.facts.length;
  const empty = listed === 0 && data.impression === null;
  return (
    <section className="y-sec" aria-label="Now">
      <h3 className="y-h2">
        Now
        {data.lastContactAt !== null && (
          <span className="y-h2-n text-[12.5px]">
            last talked {whenWords(data.lastContactAt, now)}
          </span>
        )}
      </h3>
      {data.impression !== null && <p className="y-voice">{data.impression.title}</p>}
      {empty ? (
        <p className="y-m">Nothing is live between them right now.</p>
      ) : (
        listed > 0 && (
          <div className="y-card">
            <Group
              title="Commitments"
              items={data.commitments}
              now={now}
              line={(n) => dueWords(n.dueAt, now)}
            />
            <Group title="Finished work" items={data.deliverables} now={now} />
            <Group
              title="Their situations"
              items={data.situations}
              now={now}
              line={(n) => situationTime(n, now)}
            />
            <Group title="Open asks" items={data.asks} now={now} />
            <Group title="Facts" items={data.facts} now={now} />
          </div>
        )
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
  if (q.isPending)
    return <SkeletonRows rows={2} lines={1} tight label="Loading what is live now" />;
  if (q.isError) {
    if (isRouteUnsupported(q.error)) return null;
    return <LoadFailed what="What is live now" error={q.error} onRetry={() => void q.refetch()} />;
  }
  return <PersonNowView data={q.data} now={now} />;
}

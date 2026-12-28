import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Collapsible } from '../components/kit/details-block';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import {
  MindHeader,
  MonitorError,
  MonitorRequestStatus,
  useMonitorRequest,
} from '../components/monitor-kit';
import { WithNodeDrawer } from '../components/node-drawer';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import { formatInt } from '../lib/format';
import {
  capabilityDecidable,
  capabilityTone,
  gapDecidable,
  mind2Keys,
  mindCapabilitiesSchema,
  sortCapabilities,
  type CapabilityItem,
  type GapItem,
} from '../lib/mind2';
import {
  CAPABILITY_NOTE_MAX,
  capabilityDecideBody,
  MONITOR_PATHS,
  type CapabilityDecision,
} from '../lib/monitor-actions';
import { usePersonaName } from '../lib/persona-name';
import { useNow } from '../lib/shell-data';

/*
 * Mind › Capabilities: what she can do (available, degraded, missing, asked for), how each has
 * gone (ok and failed uses, the last error code), the introduction she was given once, and her
 * gaps (things she could not do). Grant, decline or defer is a `capability_decide` request.
 */

/** Grant / Decline / Later, with an optional note. */
export function DecideButtons({ id }: { id: string }) {
  const req = useMonitorRequest();
  const [note, setNote] = useState('');
  const send = (d: CapabilityDecision): void => {
    req.send(MONITOR_PATHS.capability, capabilityDecideBody(id, d, note));
  };
  return (
    <div className="mt-2 flex flex-col gap-2">
      <input
        className="y-control w-full"
        aria-label="Note (optional)"
        placeholder="A note for her (optional)"
        maxLength={CAPABILITY_NOTE_MAX}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant="primary"
          disabled={req.busy}
          onClick={() => {
            send('grant');
          }}
        >
          Grant
        </button>
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          disabled={req.busy}
          onClick={() => {
            send('decline');
          }}
        >
          Decline
        </button>
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant="ghost"
          disabled={req.busy}
          onClick={() => {
            send('defer');
          }}
        >
          Later
        </button>
      </div>
      <MonitorRequestStatus req={req} />
    </div>
  );
}

function CapabilityCard({ c, now }: { c: CapabilityItem; now: number }) {
  return (
    <li className="y-card p-3" aria-label={c.name}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold">{c.name}</div>
          {c.purpose !== null && <p className="text-[12.5px] text-muted">{c.purpose}</p>}
        </div>
        <StatusBadge tone={capabilityTone(c.status)} label={c.status} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted tabular-nums">
        <span>{formatInt(c.okCount)} ok</span>
        <span className={c.failCount > 0 ? 'text-bad-fg' : ''}>
          {formatInt(c.failCount)} failed
        </span>
        {c.lastError !== null && (
          <span>
            last error <span className="font-mono">{c.lastError}</span>
          </span>
        )}
        {c.lastUsedAt !== null && (
          <span>
            used <RelTime iso={c.lastUsedAt} now={now} />
          </span>
        )}
        {c.version !== null && <span>v{c.version}</span>}
      </div>
      {c.tools.length > 0 && (
        <p className="mt-1 text-[11.5px] break-words text-subtle">{c.tools.join(' · ')}</p>
      )}
      {c.introduction !== null && (
        <Collapsible title="Introduction">
          <p className="text-[12.5px] whitespace-pre-wrap">{c.introduction}</p>
        </Collapsible>
      )}
      {capabilityDecidable(c) && <DecideButtons id={c.id} />}
    </li>
  );
}

function GapRow({ g, now }: { g: GapItem; now: number }) {
  return (
    <li className="rounded-lg border border-line p-3" aria-label={`Gap ${g.capability}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-[13px]">
          <span className="font-semibold">{g.capability}</span>
          <p className="text-[12.5px] break-words text-muted">{g.detail}</p>
        </div>
        <StatusBadge word={g.status} label={g.status} />
      </div>
      <p className="mt-1 text-[12px] text-muted">
        {g.count === 1 ? 'once' : `${String(g.count)} times`}, last{' '}
        <RelTime iso={g.lastAt} now={now} />
      </p>
      {gapDecidable(g) && <DecideButtons id={g.id} />}
    </li>
  );
}

export function MindCapabilitiesPage() {
  const name = usePersonaName();
  const now = useNow(60_000);
  const q = useQuery({
    queryKey: mind2Keys.capabilities,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/capabilities', mindCapabilitiesSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  return (
    <WithNodeDrawer>
      <MindHeader
        title="Capabilities"
        sub={`What ${name} can do, how it went, and what she lacks`}
      />
      {q.isPending ? (
        <div className="y-skeleton h-48 w-full" />
      ) : q.isError ? (
        <MonitorError error={q.error} what="Capabilities" onRetry={() => void q.refetch()} />
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <section aria-label="Capabilities" className="min-w-0 flex-[999_1_32rem]">
            {q.data.items.length === 0 ? (
              <p className="text-[13px] text-muted">No capability is installed.</p>
            ) : (
              <ul className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]">
                {sortCapabilities(q.data.items).map((c) => (
                  <CapabilityCard key={c.id} c={c} now={now} />
                ))}
              </ul>
            )}
          </section>
          <section aria-label="Gaps" className="flex min-w-0 flex-[1_1_18rem] flex-col gap-2">
            <h2 className="text-[13px] font-semibold">
              Gaps <span className="font-normal text-muted tabular-nums">{q.data.gaps.length}</span>
            </h2>
            {q.data.gaps.length === 0 ? (
              <p className="text-[12.5px] text-muted">Nothing she could not do.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {q.data.gaps.map((g) => (
                  <GapRow key={g.id} g={g} now={now} />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </WithNodeDrawer>
  );
}

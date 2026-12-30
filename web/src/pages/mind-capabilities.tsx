import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { DetailDrawer } from '../components/kit/drawer';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import {
  MindHeader,
  MonitorError,
  MonitorRequestStatus,
  useMonitorRequest,
} from '../components/monitor-kit';
import { EmptyCard, SkeletonRows } from '../components/kit/states';
import { WithNodeDrawer } from '../components/node-drawer';
import { useDrawer, withDrawer } from '../lib/drawer';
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
} from '../lib/mind2';
import {
  CAPABILITY_NOTE_MAX,
  capabilityDecideBody,
  MONITOR_PATHS,
  type CapabilityDecision,
} from '../lib/monitor-actions';
import { usePersonaName } from '../lib/persona-name';
import { useNow } from '../lib/shell-data';

/** The query parameter of the capability open in the drawer. */
const CAP_PARAM = 'cap';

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
    <div className="flex w-full flex-col gap-2">
      <input
        className="y-control w-full max-w-[52ch]"
        aria-label="Note (optional)"
        placeholder="A note for her (optional)"
        maxLength={CAPABILITY_NOTE_MAX}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="y-acts">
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

/** A capability's state in words: works, some trouble, not working, asked for, missing. */
function capabilityWord(c: Pick<CapabilityItem, 'status'>): string {
  switch (c.status) {
    case 'available':
      return 'works';
    case 'degraded':
      return 'some trouble';
    case 'missing':
      return 'missing';
    case 'requested':
      return 'she asks for it';
    default:
      return c.status.replaceAll('_', ' ');
  }
}

/** A capability or gap that waits for the owner: what it is, her reason, and Grant / Later. */
function DecideRow({
  title,
  badge,
  detail,
  meta,
  id,
  label,
}: {
  title: string;
  badge: string;
  detail: string | null;
  meta: ReactNode;
  id: string;
  label: string;
}) {
  return (
    <li className="y-row" aria-label={label}>
      <div className="y-rt">
        <span className="y-t">{title}</span>
        <span className="y-badge" data-tone="warn">
          {badge}
        </span>
      </div>
      {detail !== null && detail !== '' && <p className="y-m break-words">{detail}</p>}
      <p className="y-d">{meta}</p>
      <DecideButtons id={id} />
    </li>
  );
}

/** One capability in its drawer: what it is for, how it went, the tools and its introduction. */
function CapabilityPanel({ c, now }: { c: CapabilityItem; now: number }) {
  return (
    <article className="flex min-h-full flex-col" aria-label={c.name}>
      <header className="y-dh pr-[104px] max-md:pr-[100px]">
        <div>
          <h2 className="y-h1 text-[18px] break-words">{c.name}</h2>
          <div className="y-line">
            <StatusBadge tone={capabilityTone(c.status)} label={capabilityWord(c)} />
            {c.lastUsedAt !== null && (
              <span className="y-d">
                used <RelTime iso={c.lastUsedAt} now={now} />
              </span>
            )}
          </div>
        </div>
      </header>
      <div className="y-db">
        {c.purpose !== null && (
          <section className="y-sec">
            <h3 className="y-h2">What it is for</h3>
            <p className="break-words">{c.purpose}</p>
          </section>
        )}
        <section className="y-sec">
          <h3 className="y-h2">How it went</h3>
          <dl className="y-kv">
            <dt>Worked</dt>
            <dd className="tabular-nums">{formatInt(c.okCount)} ok</dd>
            <dt>Failed</dt>
            <dd className={`tabular-nums ${c.failCount > 0 ? 'text-bad-fg' : ''}`}>
              {formatInt(c.failCount)} failed
            </dd>
            <dt>Last problem</dt>
            <dd>
              {c.lastError !== null ? <span className="font-mono">{c.lastError}</span> : 'None'}
            </dd>
          </dl>
        </section>
        {c.introduction !== null && (
          <section className="y-sec">
            <h3 className="y-h2">What she was told</h3>
            <p className="y-m whitespace-pre-wrap">{c.introduction}</p>
          </section>
        )}
        <details className="y-fold">
          <summary>Details</summary>
          <dl className="y-kv mt-3">
            <dt>Capability id</dt>
            <dd className="font-mono text-[12px]">{c.id}</dd>
            {c.version !== null && (
              <>
                <dt>Version</dt>
                <dd>{c.version}</dd>
              </>
            )}
            {c.tools.length > 0 && (
              <>
                <dt>Tools</dt>
                <dd className="font-mono text-[12px] break-words">{c.tools.join(' · ')}</dd>
              </>
            )}
          </dl>
        </details>
      </div>
      {capabilityDecidable(c) && (
        <footer className="y-df" data-sticky="true">
          <DecideButtons id={c.id} />
        </footer>
      )}
    </article>
  );
}

export function MindCapabilitiesPage() {
  const name = usePersonaName();
  const now = useNow(60_000);
  const drawer = useDrawer(CAP_PARAM);
  const location = useLocation();
  const q = useQuery({
    queryKey: mind2Keys.capabilities,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/capabilities', mindCapabilitiesSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const items = q.data !== undefined ? sortCapabilities(q.data.items) : [];
  const decideCaps = items.filter(capabilityDecidable);
  const decideGaps = (q.data?.gaps ?? []).filter(gapDecidable);
  const used = items.filter((c) => !capabilityDecidable(c) && c.lastUsedAt !== null);
  const unused = items.filter((c) => !capabilityDecidable(c) && c.lastUsedAt === null);
  const otherGaps = (q.data?.gaps ?? []).filter((g) => !gapDecidable(g));
  const open = drawer.openId !== null ? items.find((c) => c.id === drawer.openId) : undefined;
  const capHref = (id: string): string =>
    `${location.pathname}${withDrawer(location.search, CAP_PARAM, id)}`;
  const nameLink = (c: CapabilityItem) => (
    <Link to={capHref(c.id)} className="text-fg hover:text-brand-fg">
      {c.name}
    </Link>
  );
  return (
    <WithNodeDrawer>
      <MindHeader
        title="Capabilities"
        sub={`What ${name} can do, how it went, and what she lacks.`}
      />
      {q.isPending ? (
        <>
          <h2 className="y-h2">What she can do</h2>
          <SkeletonRows rows={5} lines={1} tight label="Loading her capabilities" />
        </>
      ) : q.isError ? (
        <MonitorError error={q.error} what="Capabilities" onRetry={() => void q.refetch()} />
      ) : (
        <>
          <section className="y-sec" aria-label="Needs you">
            <h2 className="y-h2">
              Needs you <span className="y-h2-n">{decideCaps.length + decideGaps.length}</span>
            </h2>
            {decideCaps.length + decideGaps.length === 0 ? (
              <EmptyCard title="Nothing to decide">
                When she asks for something new or keeps running into a gap, it comes here.
              </EmptyCard>
            ) : (
              <ul className="y-card overflow-hidden">
                {decideCaps.map((c) => (
                  <DecideRow
                    key={c.id}
                    id={c.id}
                    label={c.name}
                    title={c.name}
                    badge={capabilityWord(c)}
                    detail={c.purpose}
                    meta={
                      <>
                        {formatInt(c.okCount)} ok · {formatInt(c.failCount)} failed
                        {c.lastError !== null && (
                          <>
                            {' · last error '}
                            <span className="font-mono">{c.lastError}</span>
                          </>
                        )}{' '}
                        ·{' '}
                        <Link to={capHref(c.id)} className="y-link">
                          More about it
                        </Link>
                      </>
                    }
                  />
                ))}
                {decideGaps.map((g) => (
                  <DecideRow
                    key={g.id}
                    id={g.id}
                    label={`Gap ${g.capability}`}
                    title={g.detail !== '' ? g.detail : g.capability}
                    badge="a gap"
                    detail={null}
                    meta={
                      <>
                        <span className="font-mono">{g.capability}</span> · came up{' '}
                        {g.count === 1 ? 'once' : `${String(g.count)} times`}, last{' '}
                        <RelTime iso={g.lastAt} now={now} />
                      </>
                    }
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="y-sec" aria-label="Capabilities">
            <h2 className="y-h2">
              What she can do <span className="y-h2-n">{items.length}</span>
            </h2>
            {items.length === 0 ? (
              <EmptyCard title="No capability is installed" />
            ) : (
              <>
                {used.length > 0 && (
                  <div className="y-card overflow-hidden">
                    <table className="y-tbl" data-stack="true">
                      <thead>
                        <tr>
                          <th scope="col" className="w-[34%]">
                            Capability
                          </th>
                          <th scope="col" className="w-[16%]">
                            How it goes
                          </th>
                          <th scope="col" className="y-num-c w-[10%]">
                            Worked
                          </th>
                          <th scope="col" className="y-num-c w-[10%]">
                            Failed
                          </th>
                          <th scope="col">Last problem</th>
                        </tr>
                      </thead>
                      <tbody>
                        {used.map((c) => (
                          <tr key={c.id} aria-label={c.name}>
                            <th scope="row">{nameLink(c)}</th>
                            <td>
                              <StatusBadge
                                tone={capabilityTone(c.status)}
                                label={capabilityWord(c)}
                              />
                            </td>
                            <td className="y-num-c" data-l="Worked">
                              {formatInt(c.okCount)}
                              <span className="sr-only"> ok</span>
                            </td>
                            <td
                              className={`y-num-c ${c.failCount > 0 ? 'text-bad-fg' : ''}`}
                              data-l="Failed"
                            >
                              {formatInt(c.failCount)}
                              <span className="sr-only"> failed</span>
                            </td>
                            <td className="break-words">
                              {c.lastError !== null ? (
                                <span className="font-mono text-[12px]">{c.lastError}</span>
                              ) : (
                                <span className="text-muted">None</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="y-d">Counts cover every use the core recorded.</p>
                {unused.length > 0 && (
                  <details className="y-card y-fold">
                    <summary>
                      Not used yet <span className="y-h2-n">{unused.length}</span>
                    </summary>
                    <ul className="border-t border-line">
                      {unused.map((c) => (
                        <li key={c.id} className="y-row" data-tight="true" aria-label={c.name}>
                          <div className="y-rt">
                            <span>{nameLink(c)}</span>
                            <StatusBadge
                              tone={capabilityTone(c.status)}
                              label={capabilityWord(c)}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
          </section>

          {otherGaps.length > 0 && (
            <section className="y-sec" aria-label="Gaps">
              <h2 className="y-h2">
                Other gaps she noticed <span className="y-h2-n">{otherGaps.length}</span>
              </h2>
              <ul className="y-card overflow-hidden">
                {otherGaps.map((g) => (
                  <li
                    key={g.id}
                    className="y-row"
                    data-tight="true"
                    aria-label={`Gap ${g.capability}`}
                  >
                    <div className="y-rt">
                      <span className="y-t">{g.detail !== '' ? g.detail : g.capability}</span>
                      <StatusBadge word={g.status} label={g.status.replaceAll('_', ' ')} />
                    </div>
                    <p className="y-d">
                      <span className="font-mono">{g.capability}</span> · came up{' '}
                      {g.count === 1 ? 'once' : `${String(g.count)} times`}, last{' '}
                      <RelTime iso={g.lastAt} now={now} />
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {open !== undefined && (
        <DetailDrawer overlay label={open.name} crumb={open.name} onClose={drawer.close}>
          <CapabilityPanel c={open} now={now} />
        </DetailDrawer>
      )}
    </WithNodeDrawer>
  );
}

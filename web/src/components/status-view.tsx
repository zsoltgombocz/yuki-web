import { formatDateTime, formatUptime } from '../lib/format';
import type { Status } from '../lib/schemas';
import { BudgetView } from './costs-view';
import { Badge, Card, KeyValues, outcomeTone } from './ui';

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card p-4">
      <div className="label">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

/** The daemon's live status. */
export function StatusView({ status }: { status: Status }) {
  const p = status.persona;
  const persona: [string, string][] =
    p === undefined
      ? []
      : [
          ['Persona', p.name],
          ['Clean start', p.epoch === null ? 'none' : `since ${formatDateTime(p.epoch.startedAt)}`],
        ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Mode" value={status.mode} />
        <Stat label="Running / queued" value={`${status.running} / ${status.queued}`} />
        <Stat label="Pending proactive" value={status.pendingProactive} />
        <Stat label="Outbox" value={status.outboxPending} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Today's budget">
          <BudgetView budget={status.budget} />
        </Card>
        <Card title="Daemon">
          <KeyValues
            items={[
              ['Started', formatDateTime(status.startedAt)],
              ['Uptime', formatUptime(status.uptimeSeconds)],
              ['Contract', status.contractVersion],
              ['Log store', status.logStore ? 'on' : 'off'],
              ['Traces', status.traces ? 'on' : 'off'],
              ...persona,
            ]}
          />
        </Card>
      </div>
      <Card title="Lanes">
        {status.lanes.length === 0 ? (
          <p className="text-zinc-500">No lanes.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Lane</th>
                <th scope="col">State</th>
                <th scope="col" className="text-right">
                  Queued
                </th>
              </tr>
            </thead>
            <tbody>
              {status.lanes.map((l) => (
                <tr key={l.lane}>
                  <td>
                    <div>{l.laneName}</div>
                    <div className="text-xs text-zinc-500">{l.lane}</div>
                  </td>
                  <td>
                    <Badge tone={outcomeTone(l.state)}>{l.state}</Badge>
                  </td>
                  <td className="text-right tabular-nums">{l.queued}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

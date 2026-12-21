import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { DoctorChecks } from '../components/doctor-checks';
import { IconWrench } from '../components/icons';
import { Collapsible } from '../components/kit/details-block';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { RequestStatusBanner, SendingBanner } from '../components/request-status';
import { ErrorState } from '../components/ui';
import { getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  DOCTOR_ACTION,
  DOCTOR_RUN_PATH,
  doctorRunWaiting,
  doctorSummary,
  groupChecks,
  latestDoctorRun,
} from '../lib/doctor';
import {
  adminRequestListSchema,
  createdSchema,
  isOpenRequest,
  type AdminRequest,
} from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { useNow } from '../lib/shell-data';

/** The doctor runs of the requests list (under the requests key, so filing one refreshes it). */
const doctorRequestsKey = [...personaKeys.requests, DOCTOR_ACTION] as const;

/** One finished run: its summary, when it ran and the grouped checks. */
export function DoctorRunView({ request, now }: { request: AdminRequest; now: number }) {
  const r = request.result;
  if (r === null) return null;
  const g = groupChecks(r.checks);
  const tone = g.failed.length > 0 ? 'bad' : g.warnings.length > 0 ? 'warn' : 'ok';
  return (
    <section className="y-card flex flex-col gap-3 p-4" aria-label="Latest checks">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="y-card-title">Latest checks</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            Ran <RelTime iso={r.processedAt} now={now} />
          </p>
        </div>
        <StatusBadge
          tone={tone}
          label={tone === 'bad' ? 'failing' : tone === 'warn' ? 'warnings' : 'all passed'}
        />
      </header>
      <p className="text-[13.5px] font-medium break-words">{doctorSummary(r)}</p>
      <DoctorChecks checks={r.checks ?? []} />
    </section>
  );
}

/**
 * Doctor: the same checks as `sudo yukictl doctor`, run by root on request. "Run checks" files a
 * `doctor_run` request (no authenticator code: it only reads) and follows it until root answers;
 * the latest finished run shows when the page opens, so it is useful without running again.
 */
export function DoctorPage() {
  const auth = useAuth();
  const qc = useQueryClient();
  const now = useNow(30_000);
  const [filed, setFiled] = useState<string | null>(null);
  const request = useAdminRequest(filed);
  const runs = useQuery({
    queryKey: doctorRequestsKey,
    queryFn: ({ signal }) =>
      getJson(
        '/admin/requests',
        adminRequestListSchema,
        { action: DOCTOR_ACTION, limit: 10 },
        signal,
      ),
    refetchInterval: (q) => (q.state.data?.items.some(isOpenRequest) === true ? 5_000 : false),
  });
  const send = useMutation({
    mutationFn: () => postJson(DOCTOR_RUN_PATH, {}, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      setFiled(id);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });

  const mineOpen = filed !== null && (request.data === undefined || isOpenRequest(request.data));
  const elsewhereOpen = doctorRunWaiting(runs.data?.items ?? [], now);
  const busy = send.isPending || mineOpen || elsewhereOpen;

  // Once root answered, read the list again: the new run becomes the latest.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (filed === null || request.data === undefined || isOpenRequest(request.data)) return;
    if (handled.current === filed) return;
    handled.current = filed;
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [filed, request.data, qc]);

  const mine = request.data;
  const latest =
    mine?.result?.checks !== undefined ? mine : latestDoctorRun(runs.data?.items ?? []);

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Doctor</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            The server’s health checks (services, files, permissions, the API), run by root, the
            same as <code className="font-mono text-[12px]">sudo yukictl doctor</code>
          </p>
        </div>
        <button
          type="button"
          className="y-btn"
          data-variant="primary"
          disabled={busy}
          onClick={() => {
            send.mutate();
          }}
        >
          <IconWrench className="size-4" />
          {busy ? 'Running checks…' : 'Run checks'}
        </button>
      </div>
      {send.isError && <ErrorState error={send.error} />}
      {filed !== null &&
        (request.isError ? (
          <ErrorState error={request.error} onRetry={() => void request.refetch()} />
        ) : mine === undefined ? (
          <SendingBanner />
        ) : (
          <div className="flex flex-col gap-1">
            <RequestStatusBanner request={mine} />
            {isOpenRequest(mine) && mine.hint === null && (
              <p className="text-[12px] text-muted">
                Root runs the checks and answers when they finish: a few seconds, up to a minute.
              </p>
            )}
          </div>
        ))}
      {send.isPending && filed === null && <SendingBanner />}

      {runs.isPending ? (
        <div className="y-skeleton h-40 w-full" aria-label="Loading the latest checks" />
      ) : runs.isError ? (
        <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />
      ) : latest !== null ? (
        <DoctorRunView request={latest} now={now} />
      ) : (
        <section className="y-card p-4">
          <h2 className="y-card-title">No checks yet</h2>
          <p className="mt-1 text-[13px] text-muted">
            Run the checks to see how the server is doing. They need yuki-core with contract 2.19.0;
            an older core refuses the request, and{' '}
            <code className="font-mono text-[12px]">sudo yukictl doctor</code> on the server still
            works.
          </p>
        </section>
      )}

      <Collapsible title="Doctor requests" note="what this page asked the server">
        <RequestsPanel actions={[DOCTOR_ACTION]} />
      </Collapsible>
    </div>
  );
}

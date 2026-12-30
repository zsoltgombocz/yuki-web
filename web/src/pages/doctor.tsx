import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useAdminRequest } from '../components/admin-requests';
import { RequestsFold } from '../components/requests-fold';
import { DoctorChecks } from '../components/doctor-checks';
import { IconWrench } from '../components/icons';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { RequestStatusBanner, SendingBanner } from '../components/request-status';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { PageHeader } from '../components/ui';
import { errorMessage, getJson, postJson } from '../lib/api';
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

/** One finished run: when it ran, its summary, and the checks (what to fix, what passed). */
export function DoctorRunView({ request, now }: { request: AdminRequest; now: number }) {
  const r = request.result;
  if (r === null) return null;
  const g = groupChecks(r.checks);
  const tone = g.failed.length > 0 ? 'bad' : g.warnings.length > 0 ? 'warn' : 'ok';
  return (
    <section className="flex flex-col gap-6" aria-label="Latest checks">
      <p className="y-line y-m">
        <span>
          Last run <RelTime iso={r.processedAt} now={now} />. {doctorSummary(r)}.
        </span>
        <StatusBadge
          tone={tone}
          label={tone === 'bad' ? 'failing' : tone === 'warn' ? 'warnings' : 'all passed'}
        />
      </p>
      <DoctorChecks checks={r.checks ?? []} headingLevel="h2" />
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
    <div className="y-page">
      <PageHeader
        title="Doctor"
        description={
          <>
            Checks that everything on the server is set up right, run by root, the same as{' '}
            <code className="font-mono text-[12px]">sudo yukictl doctor</code>.
          </>
        }
        actions={
          <button
            type="button"
            className="y-btn"
            data-variant="primary"
            aria-busy={busy ? 'true' : undefined}
            disabled={busy}
            onClick={() => {
              send.mutate();
            }}
          >
            {!busy && <IconWrench className="size-4" />}
            {busy ? 'Running the checks…' : 'Run the checks'}
          </button>
        }
      />
      {send.isError && (
        <p className="y-request" data-tone="bad" role="alert">
          <span className="y-request-dot" aria-hidden="true" />
          <span>{errorMessage(send.error)}</span>
        </p>
      )}
      {filed !== null &&
        (request.isError ? (
          <LoadFailed
            what="The request"
            error={request.error}
            onRetry={() => void request.refetch()}
          />
        ) : mine === undefined ? (
          <SendingBanner />
        ) : (
          <div className="flex flex-col gap-1">
            <RequestStatusBanner request={mine} />
            {isOpenRequest(mine) && mine.hint === null && (
              <p className="y-d">
                Root runs the checks and answers when they finish: a few seconds, up to a minute.
              </p>
            )}
          </div>
        ))}
      {send.isPending && filed === null && <SendingBanner />}

      {runs.isPending ? (
        <section className="y-sec" aria-label="Fix this">
          <h2 className="y-h2">Fix this</h2>
          <SkeletonRows rows={2} label="Loading the latest checks" />
        </section>
      ) : runs.isError ? (
        <LoadFailed what="The checks" error={runs.error} onRetry={() => void runs.refetch()} />
      ) : latest !== null ? (
        <DoctorRunView request={latest} now={now} />
      ) : (
        <EmptyCard title="Not checked yet">
          Press “Run the checks”. They need yuki-core with contract 2.19.0; on an older core{' '}
          <code className="font-mono text-[12px]">sudo yukictl doctor</code> on the server still
          works.
        </EmptyCard>
      )}

      <RequestsFold
        title="Doctor requests"
        note="what this page asked the server"
        actions={[DOCTOR_ACTION]}
      />
    </div>
  );
}

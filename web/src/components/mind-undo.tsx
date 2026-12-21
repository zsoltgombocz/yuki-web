import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { mindKeys } from '../lib/mind';
import { MIND_REVERT_PATH, revertBody } from '../lib/mind-habits';
import { ideaActionPhase, mindTimelineKeys } from '../lib/mind-timeline';
import { createdSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { useAdminRequest } from './admin-requests';
import { MindNodeDetailView } from './mind-view';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * Undo of one change of her mind from the node details: a `mind_revert` request without an
 * authenticator code (the undo is itself an event, so nothing is lost). Its status line follows
 * the request to the end; once root answered, the node, the graph and the timeline are read again.
 */

/** An undo filed from the node details. */
interface FiledUndo {
  nodeId: string;
  eventId: number;
  requestId: string;
}

/** What {@link useMindUndo} gives the node details. */
export interface MindUndo {
  onUndo: (eventId: number) => void;
  busy: boolean;
  status?: ReactNode;
}

/**
 * Undo for the node shown in the details. Only the last undo filed for this node is followed;
 * another node shows no status line.
 */
export function useMindUndo(nodeId: string | null): MindUndo {
  const auth = useAuth();
  const qc = useQueryClient();
  const [filed, setFiled] = useState<FiledUndo | null>(null);
  const request = useAdminRequest(filed?.requestId ?? null);
  const send = useMutation({
    mutationFn: (v: { nodeId: string; eventId: number }) =>
      postJson(MIND_REVERT_PATH, revertBody(v.eventId), createdSchema, auth.csrfToken).then(
        ({ id }) => ({ ...v, requestId: id }),
      ),
    onSuccess: (f) => {
      setFiled(f);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const phase = ideaActionPhase({
    sending: send.isPending,
    filed: filed !== null,
    request: request.data,
  });
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (filed === null || (phase !== 'done' && phase !== 'refused')) return;
    if (handled.current === filed.requestId) return;
    handled.current = filed.requestId;
    void qc.invalidateQueries({ queryKey: mindKeys.node(filed.nodeId) });
    void qc.invalidateQueries({ queryKey: mindKeys.graph });
    void qc.invalidateQueries({ queryKey: mindTimelineKeys.timeline });
  }, [phase, filed, qc]);

  const busy = phase === 'sending' || phase === 'waiting';
  const shown = filed?.nodeId === nodeId ? filed : null;
  const sendingHere = send.isPending && send.variables.nodeId === nodeId;
  const status =
    send.isError && send.variables.nodeId === nodeId ? (
      <ErrorState error={send.error} />
    ) : sendingHere ? (
      <SendingBanner />
    ) : shown !== null ? (
      request.isError ? (
        <ErrorState error={request.error} onRetry={() => void request.refetch()} />
      ) : request.data === undefined ? (
        <SendingBanner />
      ) : (
        <RequestStatusBanner
          request={request.data}
          aside={<span className="font-mono">event {shown.eventId}</span>}
        />
      )
    ) : null;
  return {
    onUndo: (eventId) => {
      if (nodeId === null) return;
      send.mutate({ nodeId, eventId });
    },
    busy,
    ...(status !== null ? { status } : {}),
  };
}

/**
 * The node details with Undo on the changes root can undo. Mounted only while a node's details
 * are shown, so the page itself needs no session context.
 */
export function MindNodeDetailWithUndo(
  props: Omit<ComponentProps<typeof MindNodeDetailView>, 'undo'>,
) {
  const undo = useMindUndo(props.detail.node.id);
  return <MindNodeDetailView {...props} undo={undo} />;
}

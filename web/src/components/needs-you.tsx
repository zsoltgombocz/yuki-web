import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import { contentListQuery } from '../lib/content';
import { attentionSchema, mind2Keys } from '../lib/mind2';
import { ANSWER_MAX, answerProblem, askAnswerBody, MONITOR_PATHS } from '../lib/monitor-actions';
import { needsYouItems, serverNeedsYouItems, type NeedsYouItem } from '../lib/needs-you';
import { MonitorRequestStatus, useMonitorRequest } from './monitor-kit';
import { useStatus } from '../lib/persona-name';
import {
  useBackupStatus,
  useNow,
  useOpenMerges,
  usePromiseList,
  useReleaseList,
} from '../lib/shell-data';
import { IconAlert, IconClose, IconInfoDot, IconXCircle } from './icons';
import { isTyping } from './kit/controls';

/**
 * Everything that waits for the owner: the server's list (`GET /attention`, contract 2.35.0)
 * when the core has it, else computed here from the shell's shared reads (the same query keys as
 * the pages, so nothing is fetched twice) and the content board's list, as for older cores.
 */
export function useNeedsYou(): NeedsYouItem[] {
  const attention = useQuery({
    queryKey: mind2Keys.attention,
    queryFn: ({ signal }) => getJson('/api/v1/attention', attentionSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const status = useStatus();
  const backup = useBackupStatus();
  const promises = usePromiseList();
  const releases = useReleaseList();
  const merges = useOpenMerges();
  const content = useQuery({ ...contentListQuery(), refetchInterval: 5 * 60_000 });
  const now = useNow(60_000);
  const client = needsYouItems({
    status: status.data,
    statusError: status.error,
    backup: backup.data,
    promises: promises.data?.items,
    releases: releases.data,
    merges: merges.data?.items,
    content: content.data,
    now,
  });
  if (attention.data === undefined) return client;
  return serverNeedsYouItems(attention.data, client.find((i) => i.key === 'offline') ?? null);
}

/** Answer one of her asks in place (`ask_answer`). */
export function AskAnswerForm({ askId }: { askId: string }) {
  const req = useMonitorRequest();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="mt-2 flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const p = answerProblem(text);
        setProblem(p);
        if (p === null) req.send(MONITOR_PATHS.answer, askAnswerBody(askId, text));
      }}
    >
      <textarea
        className="y-control min-h-16 w-full"
        aria-label="Your answer"
        placeholder="Your answer…"
        maxLength={ANSWER_MAX}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      {problem !== null && <p className="text-[12px] text-bad-fg">{problem}</p>}
      <div>
        <button type="submit" className="y-btn" data-size="sm" disabled={req.busy}>
          Send answer
        </button>
      </div>
      <MonitorRequestStatus req={req} />
    </form>
  );
}

/** A list of attention items, each with its cause and a link to where it is decided. */
export function AttentionList({
  items,
  onNavigate,
}: {
  items: readonly NeedsYouItem[];
  onNavigate?: () => void;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((i) => (
        <li key={i.key} className="y-attention" data-tone={i.tone}>
          <span className="mt-0.5 shrink-0 text-[var(--c-fg)]">
            {i.tone === 'bad' ? (
              <IconXCircle className="size-4" />
            ) : i.tone === 'warn' ? (
              <IconAlert className="size-4" />
            ) : (
              <IconInfoDot className="size-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold">{i.title}</div>
            <div className="mt-0.5 text-[12px] break-words text-muted">{i.detail}</div>
            {i.askId !== undefined && <AskAnswerForm askId={i.askId} />}
          </div>
          <Link
            to={i.to}
            onClick={onNavigate}
            className="shrink-0 text-[12.5px] font-semibold whitespace-nowrap text-[var(--c-fg)] hover:underline"
          >
            {i.action} →
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The "Needs you" drawer, over every page; Esc, the backdrop or a link closes it. */
export function NeedsYouDrawer({
  items,
  onClose,
}: {
  items: readonly NeedsYouItem[];
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !isTyping(e.target)) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Needs you">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <div
        ref={panel}
        tabIndex={-1}
        className="y-drawer absolute inset-y-2 right-2 flex w-[calc(100%-1rem)] max-w-[440px] flex-col outline-none"
      >
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="y-card-title">Needs you</h2>
          <button
            type="button"
            className="y-icon-btn"
            data-size="sm"
            aria-label="Close"
            onClick={onClose}
          >
            <IconClose className="size-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {items.length === 0 ? (
            <p className="text-[13px] text-muted">Nothing needs you right now.</p>
          ) : (
            <AttentionList items={items} onNavigate={onClose} />
          )}
        </div>
      </div>
    </div>
  );
}

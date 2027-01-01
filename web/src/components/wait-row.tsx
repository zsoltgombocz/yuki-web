import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { BACKUP_STEPS, backupKeys } from '../lib/backup';
import { CONTENT_PATHS, contentDetailQuery, contentKeys } from '../lib/content';
import type { WaitItem } from '../lib/home-waits';
import { mergeKeys, MERGE_APPLY_PATH, MERGE_REJECT_PATH } from '../lib/merges';
import { mind2Keys } from '../lib/mind2';
import {
  ANSWER_MAX,
  askAnswerBody,
  capabilityDecideBody,
  MONITOR_PATHS,
  transitionBody,
} from '../lib/monitor-actions';
import { nodeHref } from '../lib/node-links';
import { promiseActionPath, promiseKeys } from '../lib/promises';
import { talkDecideBody, TALK_SESSIONS_KEY } from '../lib/talk-sessions';
import {
  IconAlert,
  IconBackup,
  IconCheck,
  IconClock,
  IconContent,
  IconDatabase,
  IconInfoDot,
  IconKey,
  IconPromise,
  IconUpdate,
  IconUsers,
} from './icons';
import { useMonitorRequest } from './monitor-kit';

/*
 * One line of Home › Waits for you, in every state: one line with its action, opened with the
 * details, "Sending…", done (a short result, then the line goes), "Didn't work" with Try again,
 * and the confirm of what cannot be undone ("Reject for good" / "Keep").
 */

/** A request of a line: what it sent (to try again) and the result word when it is done. */
function useWaitRequest(onDone: (word: string) => void) {
  const req = useMonitorRequest();
  const qc = useQueryClient();
  const last = useRef<{ path: string; body: unknown } | null>(null);
  const [word, setWord] = useState('Done');
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (req.filed === null || req.phase !== 'done' || handled.current === req.filed) return;
    handled.current = req.filed;
    for (const key of [
      mind2Keys.all,
      contentKeys.all,
      TALK_SESSIONS_KEY,
      mergeKeys.all,
      promiseKeys.list,
      backupKeys.status,
    ])
      void qc.invalidateQueries({ queryKey: key });
    onDone(word);
  }, [req.filed, req.phase, qc, onDone, word]);
  const refused = req.mutation.isError || req.phase === 'refused';
  const state: 'idle' | 'sending' | 'done' | 'bad' = refused
    ? 'bad'
    : req.phase === 'done'
      ? 'done'
      : req.busy
        ? 'sending'
        : 'idle';
  return {
    state,
    word,
    send: (path: string, body: unknown, result: string) => {
      last.current = { path, body };
      setWord(result);
      req.send(path, body);
    },
    retry: () => {
      if (last.current !== null) req.send(last.current.path, last.current.body);
    },
  };
}
type WaitRequest = ReturnType<typeof useWaitRequest>;

/** A small button of a line. */
function B({
  children,
  primary,
  danger,
  ghost,
  onClick,
}: {
  children: ReactNode;
  primary?: boolean;
  danger?: boolean;
  ghost?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="y-btn"
      data-size="sm"
      data-variant={danger ? 'danger-fill' : primary ? 'primary' : ghost ? 'ghost' : undefined}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** The line's state on the right, while it is sent, done or refused. */
function StateLine({ req }: { req: WaitRequest }) {
  if (req.state === 'sending')
    return (
      <span className="y-wstate text-run-fg" role="status">
        <IconClock className="size-4" />
        Sending…
      </span>
    );
  if (req.state === 'done')
    return (
      <span className="y-wstate text-ok-fg" role="status">
        <IconCheck className="size-4" />
        {req.word}
      </span>
    );
  if (req.state === 'bad')
    return (
      <span className="flex items-center gap-2">
        <span className="y-wstate text-bad-fg" role="alert">
          <IconAlert className="size-4" />
          Didn&apos;t work
        </span>
        <B onClick={req.retry}>Try again</B>
      </span>
    );
  return null;
}

function iconOf(w: WaitItem): ReactNode {
  if (w.problem) return <IconAlert />;
  switch (w.act.kind) {
    case 'post':
      return <IconContent />;
    case 'question':
      return <IconInfoDot />;
    case 'person':
      return <IconUsers />;
    case 'promise':
    case 'promise-node':
      return <IconPromise />;
    case 'capability':
      return <IconKey />;
    case 'merge':
      return <IconDatabase />;
    case 'backup':
      return <IconBackup />;
    case 'link':
      return w.act.button === 'Update' ? <IconUpdate /> : <IconInfoDot />;
  }
}

/** A post: its text, then Approve, Change (a note back to her) or Reject (for good). */
function PostBody({ id, req, shown }: { id: string; req: WaitRequest; shown?: string }) {
  const detail = useQuery(contentDetailQuery(id));
  const [mode, setMode] = useState<'none' | 'change' | 'reject'>('none');
  const [note, setNote] = useState('');
  const latest = detail.data?.versions.at(-1);
  // The text comes with the line (contract 2.44.0); the approval still needs the exact version.
  if (detail.isPending)
    return shown !== undefined ? (
      <p className="y-wsay">{shown}</p>
    ) : (
      <p className="y-m">Reading the post…</p>
    );
  if (detail.isError || latest === undefined)
    return (
      <p className="y-m">
        The post could not be read.{' '}
        <Link to={`/content?content=${encodeURIComponent(id)}`} className="y-link">
          Open it in Content
        </Link>
      </p>
    );
  return (
    <>
      {latest.posts.map((p, i) => (
        <p key={i} className="y-wsay">
          {p.text}
        </p>
      ))}
      {req.state === 'idle' &&
        (mode === 'reject' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <B
              danger
              onClick={() => {
                req.send(CONTENT_PATHS.decide, { id, decision: 'reject' }, 'Rejected');
              }}
            >
              Reject for good
            </B>
            <B
              ghost
              onClick={() => {
                setMode('none');
              }}
            >
              Keep
            </B>
          </div>
        ) : mode === 'change' ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim() === '') return;
              req.send(
                CONTENT_PATHS.decide,
                { id, decision: 'changes', note: note.trim() },
                'Sent back',
              );
            }}
          >
            <textarea
              className="y-control min-h-16 w-full"
              aria-label="What should change?"
              placeholder="What should change?"
              maxLength={2000}
              autoFocus
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
            <div className="flex gap-1.5">
              <button type="submit" className="y-btn" data-size="sm" data-variant="primary">
                Send
              </button>
              <B
                ghost
                onClick={() => {
                  setMode('none');
                }}
              >
                Cancel
              </B>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <B
              primary
              onClick={() => {
                req.send(
                  CONTENT_PATHS.approve,
                  { id, versionId: latest.id, hash: latest.hash },
                  'Approved',
                );
              }}
            >
              Approve
            </B>
            <B
              onClick={() => {
                setMode('change');
              }}
            >
              Change
            </B>
            <B
              ghost
              onClick={() => {
                setMode('reject');
              }}
            >
              Reject
            </B>
          </div>
        ))}
    </>
  );
}

/** Her question: the answer box and Send. */
function AnswerForm({ askId, req }: { askId: string; req: WaitRequest }) {
  const [text, setText] = useState('');
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() === '') return;
        req.send(MONITOR_PATHS.answer, askAnswerBody(askId, text), 'Answered');
      }}
    >
      <textarea
        className="y-control min-h-16 w-full"
        aria-label="Your answer"
        placeholder="Your answer"
        maxLength={ANSWER_MAX}
        autoFocus
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <div>
        <button type="submit" className="y-btn" data-size="sm" data-variant="primary">
          Send
        </button>
      </div>
    </form>
  );
}

/**
 * The actions of a line: the ones shown on the line itself (closed), and the full set when it is
 * opened. `setOpen` opens the details.
 */
function actionsOf(
  w: WaitItem,
  req: WaitRequest,
  open: boolean,
  setOpen: (v: boolean) => void,
): { inline: ReactNode; body: ReactNode } {
  const a = w.act;
  switch (a.kind) {
    case 'post':
      return {
        inline: open ? null : (
          <B
            onClick={() => {
              setOpen(true);
            }}
          >
            Read
          </B>
        ),
        body: (
          <PostBody id={a.id} req={req} {...(w.text2 !== undefined ? { shown: w.text2 } : {})} />
        ),
      };
    case 'question': {
      const said = w.said ?? w.detail;
      return {
        inline: open ? null : (
          <B
            onClick={() => {
              setOpen(true);
            }}
          >
            Answer
          </B>
        ),
        body: (
          <>
            {said !== null && <p className="y-wsay">{said}</p>}
            {req.state === 'idle' && <AnswerForm askId={a.askId} req={req} />}
          </>
        ),
      };
    }
    case 'person': {
      const decide = (decision: 'approve' | 'reject' | 'block', word: string): void => {
        req.send('/admin/talk/decide', talkDecideBody(a.personId, decision), word);
      };
      const name = a.name;
      return {
        inline: open ? null : (
          <>
            <B
              onClick={() => {
                decide('approve', `${name} is in`);
              }}
            >
              Let in
            </B>
            <B
              ghost
              onClick={() => {
                decide('reject', 'Turned down');
              }}
            >
              Turn down
            </B>
          </>
        ),
        body: (
          <>
            {a.facts.length > 0 && (
              <dl className="y-wkv">
                {a.facts.map((f) => (
                  <Fragment key={f.label}>
                    <dt>{f.label}</dt>
                    <dd className="break-words">{f.value}</dd>
                  </Fragment>
                ))}
              </dl>
            )}
            {req.state === 'idle' && (
              <div className="flex flex-wrap gap-1.5">
                <B
                  primary
                  onClick={() => {
                    decide('approve', `${name} is in`);
                  }}
                >
                  Let in
                </B>
                <B
                  onClick={() => {
                    decide('reject', 'Turned down');
                  }}
                >
                  Turn down
                </B>
                <B
                  ghost
                  onClick={() => {
                    decide('block', 'Blocked');
                  }}
                >
                  Block
                </B>
              </div>
            )}
          </>
        ),
      };
    }
    case 'promise':
      return {
        inline: (
          <>
            <B
              onClick={() => {
                req.send(promiseActionPath('drop'), { id: a.id }, 'Dropped');
              }}
            >
              Drop
            </B>
            <B
              ghost
              onClick={() => {
                req.send(promiseActionPath('close'), { id: a.id }, 'Closed');
              }}
            >
              It&apos;s done
            </B>
          </>
        ),
        body: w.detail !== null ? <p className="y-m">{w.detail}</p> : null,
      };
    case 'promise-node':
      return {
        inline: (
          <>
            <B
              onClick={() => {
                req.send(
                  MONITOR_PATHS.transition,
                  transitionBody(a.nodeId, 'dropped', undefined, 'Not needed'),
                  'Dropped',
                );
              }}
            >
              Drop
            </B>
            <Link
              to={nodeHref(a.nodeId, 'commitment')}
              className="y-btn"
              data-size="sm"
              data-variant="ghost"
            >
              Open
            </Link>
          </>
        ),
        body: w.detail !== null ? <p className="y-m">{w.detail}</p> : null,
      };
    case 'capability': {
      const decide = (d: 'grant' | 'decline', word: string): void => {
        req.send(MONITOR_PATHS.capability, capabilityDecideBody(a.id, d), word);
      };
      const said = w.said ?? w.detail;
      return {
        inline: (
          <>
            <B
              onClick={() => {
                decide('grant', 'Allowed');
              }}
            >
              Allow
            </B>
            <B
              ghost
              onClick={() => {
                decide('decline', 'Declined');
              }}
            >
              Decline
            </B>
          </>
        ),
        body: said !== null ? <p className="y-wsay">{said}</p> : null,
      };
    }
    case 'merge':
      return {
        inline: (
          <>
            <B
              onClick={() => {
                req.send(MERGE_APPLY_PATH, { id: a.id }, 'Merged');
              }}
            >
              Merge
            </B>
            <B
              ghost
              onClick={() => {
                req.send(MERGE_REJECT_PATH, { id: a.id }, 'Kept both');
              }}
            >
              Keep both
            </B>
          </>
        ),
        body: (
          <Link to="/memory?tab=merges" className="y-link text-[13px]">
            See both memories
          </Link>
        ),
      };
    case 'backup': {
      const step = BACKUP_STEPS[a.step];
      return {
        inline: (
          <>
            <B
              onClick={() => {
                req.send(step.path, {}, 'Started');
              }}
            >
              {step.button}
            </B>
            <Link to="/backup" className="y-btn max-md:hidden" data-size="sm" data-variant="ghost">
              Open Backup
            </Link>
          </>
        ),
        body: w.detail !== null ? <p className="y-m">{w.detail}</p> : null,
      };
    }
    case 'link':
      return {
        inline: (
          <Link to={a.to} className="y-btn" data-size="sm">
            {a.button}
          </Link>
        ),
        body: w.detail !== null ? <p className="y-m">{w.detail}</p> : null,
      };
  }
}

/** One line of Waits for you. `onDone` tells the list it may go once its state changed. */
export function WaitRow({
  item: w,
  initiallyOpen = false,
  onDone,
}: {
  item: WaitItem;
  initiallyOpen?: boolean;
  onDone: (key: string, word: string) => void;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const req = useWaitRequest((word) => {
    onDone(w.key, word);
  });
  const { inline, body } = actionsOf(w, req, open, setOpen);
  const hasBody = body !== null;
  return (
    <li
      className="y-w"
      data-open={open && hasBody ? 'true' : undefined}
      data-state={w.problem || req.state === 'bad' ? 'bad' : undefined}
      aria-label={`${w.lead} ${w.text}`.trim()}
    >
      <div className="y-wh">
        <button
          type="button"
          className="y-wt"
          aria-expanded={hasBody ? open : undefined}
          onClick={() => {
            if (hasBody) setOpen(!open);
          }}
        >
          {iconOf(w)}
          <span className="y-wtx">
            <b>{w.lead}</b>
            {w.text !== '' && ` ${w.text}`}
          </span>
        </button>
        <div className="y-wa">{req.state === 'idle' ? inline : <StateLine req={req} />}</div>
      </div>
      {open && hasBody && <div className="y-wb">{body}</div>}
    </li>
  );
}

/** A line that was just done: its result, until the list lets it go. */
export function DoneRow({ item: w, word }: { item: WaitItem; word: string }) {
  return (
    <li className="y-w" aria-label={`${w.lead} ${w.text}`.trim()}>
      <div className="y-wh">
        <span className="y-wt cursor-default">
          {iconOf(w)}
          <span className="y-wtx">
            <b>{w.lead}</b>
            {w.text !== '' && ` ${w.text}`}
          </span>
        </span>
        <div className="y-wa">
          <span className="y-wstate text-ok-fg" role="status">
            <IconCheck className="size-4" />
            {word}
          </span>
        </div>
      </div>
    </li>
  );
}

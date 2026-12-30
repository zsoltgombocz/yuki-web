import { Link } from 'react-router';
import { needsYouBadge, needsYouGroups, toneWord, type NeedsYouItem } from '../lib/needs-you';
import { AskActions, EndNodeButton } from './ask-actions';
import { IconCheck } from './icons';
import { DetailDrawer } from './kit/drawer';
import { EmptyCard } from './kit/states';

export { useNeedsYou } from './use-needs-you';

export { AskAnswerForm } from './ask-actions';

/** One waiting item as a row: what it is, its badge, the quick moves, and the link to it. */
function NeedsYouRow({
  i,
  onNavigate,
}: {
  i: NeedsYouItem;
  onNavigate?: (() => void) | undefined;
}) {
  return (
    <li className="y-row" aria-label={i.title}>
      <div className="y-rt">
        <Link to={i.to} onClick={onNavigate} className="y-t">
          {i.title}
        </Link>
        <span className="y-badge" data-tone={i.tone === 'info' ? undefined : i.tone}>
          {toneWord(i.tone)}
        </span>
      </div>
      {i.detail !== '' && <p className="y-m break-words">{i.detail}</p>}
      {i.askId !== undefined && <AskActions askId={i.askId} />}
      {i.endNodeId !== undefined && <EndNodeButton nodeId={i.endNodeId} />}
      {i.askId === undefined && i.endNodeId === undefined && (
        <div className="y-acts">
          <Link
            to={i.to}
            onClick={onNavigate}
            className="y-btn"
            data-size="sm"
            data-variant="primary"
          >
            {i.action}
          </Link>
        </div>
      )}
    </li>
  );
}

/**
 * A list of attention items, each with its cause, the quick actions it allows (answer or drop a
 * question, end a stale promise) and a link that opens the item itself.
 */
export function AttentionList({
  items,
  onNavigate,
}: {
  items: readonly NeedsYouItem[];
  onNavigate?: () => void;
}) {
  return (
    <ul className="y-card overflow-hidden">
      {items.map((i) => (
        <NeedsYouRow key={i.key} i={i} onNavigate={onNavigate} />
      ))}
    </ul>
  );
}

/**
 * Everything that waits, by the page where it is decided (the worst page first), each page a
 * section with its count and its items as rows.
 */
export function NeedsYouGroups({
  items,
  onNavigate,
}: {
  items: readonly NeedsYouItem[];
  onNavigate?: () => void;
}) {
  return (
    <>
      {needsYouGroups(items).map((g) => (
        <section key={g.page} className="y-sec" aria-label={g.label}>
          <h3 className="y-h2">
            {g.page === 'other' ? (
              g.label
            ) : (
              <Link to={g.page} onClick={onNavigate} className="text-fg hover:text-brand-fg">
                {g.label}
              </Link>
            )}
            <span className="y-h2-n">{g.items.length}</span>
          </h3>
          <AttentionList items={g.items} {...(onNavigate !== undefined ? { onNavigate } : {})} />
        </section>
      ))}
    </>
  );
}

/**
 * The "Needs you" drawer over every page, after the design: the count and "the most urgent
 * first" in its head, then a section per page. Esc, the shade, Close or a link closes it.
 */
export function NeedsYouDrawer({
  items,
  onClose,
}: {
  items: readonly NeedsYouItem[];
  onClose: () => void;
}) {
  return (
    <DetailDrawer overlay copyLink={false} label="Needs you" crumb="Needs you" onClose={onClose}>
      <header className="y-dh pr-[64px] max-md:pr-[60px]">
        <div>
          <h2 className="y-h1 text-[18px]">Needs you</h2>
          <div className="y-line">
            {items.length === 0 ? (
              <span className="y-badge" data-tone="ok">
                all clear
              </span>
            ) : (
              <>
                <span
                  className="y-badge"
                  data-tone={needsYouBadge(items)?.tone === 'bad' ? 'bad' : 'warn'}
                >
                  {items.length} waiting
                </span>
                <span className="y-d">the most urgent first</span>
              </>
            )}
          </div>
        </div>
      </header>
      <div className="y-db">
        {items.length === 0 ? (
          <EmptyCard title="All clear" icon={<IconCheck className="size-6" />}>
            Nothing waits for you.
          </EmptyCard>
        ) : (
          <NeedsYouGroups items={items} onNavigate={onClose} />
        )}
      </div>
    </DetailDrawer>
  );
}

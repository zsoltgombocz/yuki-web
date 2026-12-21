import { Link } from 'react-router';
import { memoryPagePath, visibilityLabel } from '../lib/memories';
import type { MemoryItem } from '../lib/people';
import { isListSection, orderPages, parsePersonPage } from '../lib/person-page';
import { IconHistory, IconLock } from './icons';
import { RelTime } from './kit/rel-time';

/*
 * "Her page about them": the pages Yuki keeps about a person in her own words, one per
 * compartment, private first. Each section is a heading; running jokes, ongoing stories and
 * questions are bullet lists. The page text is the model's words, rendered as React text only.
 * "History" opens the memory's revisions, where what left the page and why is kept.
 */

/** The message when she has no page about the person yet. */
export const NO_PERSON_PAGE = 'No page yet — she writes one after a night with conversations.';

/** One page: its compartment, last update, link to its history and its sections. */
function PersonPage({ page, now }: { page: MemoryItem; now: number }) {
  const sections = parsePersonPage(page.content);
  const priv = page.visibility.kind === 'private';
  return (
    <article
      aria-label={`Page (${visibilityLabel(page.visibility)})`}
      className="flex flex-col gap-3 rounded-lg border border-line px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
        <span className="y-badge inline-flex items-center gap-1" data-tone="quiet">
          {priv && <IconLock className="size-3 shrink-0" />}
          {visibilityLabel(page.visibility)}
        </span>
        <span>
          updated <RelTime iso={page.updatedAt} now={now} />
        </span>
        <Link
          to={memoryPagePath(page.id)}
          className="ml-auto inline-flex items-center gap-1 text-brand-fg hover:underline"
          title="What changed on this page, and why"
        >
          <IconHistory className="size-3.5" />
          History
          {page.revisions > 0 && <span className="tabular-nums">({page.revisions})</span>}
        </Link>
      </div>
      {sections.length === 0 ? (
        <p className="text-[12.5px] text-subtle">The page is empty.</p>
      ) : (
        sections.map((s, i) => (
          <section key={i} className="flex flex-col gap-1 text-[13px] leading-snug">
            {s.heading !== null && (
              <h4 className="text-[12px] font-semibold tracking-wide text-muted">{s.heading}</h4>
            )}
            {s.text !== '' && <p className="break-words whitespace-pre-wrap">{s.text}</p>}
            {isListSection(s) &&
              (s.items.length === 0 ? (
                s.text === '' && <p className="text-subtle">Nothing right now.</p>
              ) : (
                <ul className="flex list-disc flex-col gap-0.5 pl-5">
                  {s.items.map((item, j) => (
                    <li key={j} className="break-words">
                      {item}
                    </li>
                  ))}
                </ul>
              ))}
          </section>
        ))
      )}
    </article>
  );
}

/**
 * The "Her page about them" card. `pages` undefined means the core is older than contract 2.21.0
 * and has no pages: the card then says so instead of claiming there is no page.
 */
export function PersonPagesCard({
  pages,
  now,
}: {
  pages: readonly MemoryItem[] | undefined;
  now: number;
}) {
  return (
    <section aria-label="Her page about them" className="flex flex-col gap-2">
      <h3 className="y-card-title">Her page about them</h3>
      {pages === undefined ? (
        <p className="text-[12.5px] text-subtle">
          Her pages about people need yuki-core with contract 2.21.0: update yuki-core.
        </p>
      ) : pages.length === 0 ? (
        <p className="text-[12.5px] text-subtle">{NO_PERSON_PAGE}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {orderPages(pages).map((p) => (
            <PersonPage key={p.id} page={p} now={now} />
          ))}
        </div>
      )}
    </section>
  );
}

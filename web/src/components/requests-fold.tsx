import { RequestsPanel } from './admin-requests';

/**
 * What a page asked the server (its admin requests), folded at the end of the page as a card.
 */
export function RequestsFold({
  title,
  note,
  actions,
}: {
  title: string;
  /** A short line after the title ("what this page asked the server"). */
  note?: string;
  actions: readonly string[];
}) {
  return (
    <details className="y-card y-fold">
      <summary>
        {title}
        {note !== undefined && <span className="y-d ml-auto font-normal">{note}</span>}
      </summary>
      <div className="border-t border-line p-4">
        <RequestsPanel actions={actions} />
      </div>
    </details>
  );
}

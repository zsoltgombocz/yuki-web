import { useEffect, useRef } from 'react';

/**
 * Loads the next page when it scrolls into view, with a button as the accessible fallback.
 */
export function LoadMore({
  hasMore,
  loading,
  onLoad,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoad: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const loadRef = useRef(onLoad);
  useEffect(() => {
    loadRef.current = onLoad;
  }, [onLoad]);
  useEffect(() => {
    const el = ref.current;
    if (el === null || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadRef.current();
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => {
      io.disconnect();
    };
  }, [hasMore]);
  if (!hasMore) return <div className="py-4 text-center text-xs text-zinc-400">End of list</div>;
  return (
    <div ref={ref} className="flex justify-center py-4">
      <button type="button" className="btn" disabled={loading} onClick={onLoad}>
        {loading ? 'Loading…' : 'Load more'}
      </button>
    </div>
  );
}

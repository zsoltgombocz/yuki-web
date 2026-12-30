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
  if (!hasMore) return <p className="y-d py-4 text-center">End of list</p>;
  return (
    <div ref={ref} className="flex justify-center py-4">
      <button
        type="button"
        className="y-btn"
        aria-busy={loading ? 'true' : undefined}
        disabled={loading}
        onClick={onLoad}
      >
        {loading ? 'Loading…' : 'Load more'}
      </button>
    </div>
  );
}

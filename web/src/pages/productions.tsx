import { useQuery } from '@tanstack/react-query';
import { DetailDrawer } from '../components/kit/drawer';
import {
  FormatMix,
  NewProductionForm,
  ProductionPanel,
  ProductionQueue,
  ProductionsNeedNewerCore,
} from '../components/productions-view';
import { ErrorState } from '../components/ui';
import { isRouteUnsupported } from '../lib/core-support';
import { useDrawer } from '../lib/drawer';
import { usePersonaName } from '../lib/persona-name';
import { productionListQuery } from '../lib/productions';
import { useNow } from '../lib/shell-data';

/**
 * Productions: the short videos she works on. She proposes video ideas; an accepted one waits
 * here until you start it, and "New video" starts one on your own topic. The queue puts what
 * waits for your review first, then the accepted ideas waiting for you to start; a row opens the
 * production in the drawer (its own URL: `?production=`) with Start, the script review, its
 * revisions and state changes, and Approve, Ask for changes and Reject. Nothing is published by
 * her.
 */
export function ProductionsPage() {
  const name = usePersonaName();
  const now = useNow();
  const drawer = useDrawer('production');
  const list = useQuery(productionListQuery());
  const unsupported = list.isError && isRouteUnsupported(list.error);
  const compact = drawer.openId !== null;

  return (
    <div
      className={`grid gap-5 ${compact ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,640px)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Productions</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            Short videos {name} works on: she proposes video ideas, and research for a video starts
            only when you start it (an accepted idea, or a new video on your own topic). Then a
            script with marked facts and sources, a fact check and filters, and your review. Nothing
            is published by her.
          </p>
        </div>
        {!unsupported && <NewProductionForm onOpen={drawer.open} />}
        {unsupported ? (
          <ProductionsNeedNewerCore />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.isPending ? (
          <div className="y-skeleton h-48 w-full" aria-label="Loading the productions" />
        ) : (
          <>
            <ProductionQueue
              list={list.data}
              now={now}
              selectedId={drawer.openId}
              onOpen={drawer.open}
            />
            <FormatMix formatMix={list.data.formatMix} targetMix={list.data.targetMix} />
          </>
        )}
      </div>
      {drawer.openId !== null && !unsupported && (
        <DetailDrawer label={`Production ${drawer.openId}`} onClose={drawer.close}>
          <ProductionPanel id={drawer.openId} />
        </DetailDrawer>
      )}
    </div>
  );
}

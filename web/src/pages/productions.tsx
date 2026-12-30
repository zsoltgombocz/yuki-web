import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { DetailDrawer } from '../components/kit/drawer';
import {
  FormatMix,
  NewProductionForm,
  ProductionPanel,
  ProductionQueue,
  ProductionsNeedNewerCore,
} from '../components/productions-view';
import { LoadFailed, SkeletonRows } from '../components/kit/states';
import { isRouteUnsupported } from '../lib/core-support';
import { useDrawer } from '../lib/drawer';
import { usePersonaName } from '../lib/persona-name';
import { productionListQuery } from '../lib/productions';
import { useNow } from '../lib/shell-data';

/**
 * Productions: the short videos she works on. She proposes video ideas; an accepted one waits
 * here until you start it, and "New video" starts one on your own topic. The queue puts what
 * waits for your review first, then the accepted ideas waiting for you to start; a row opens the
 * production in a full-height drawer over the page (its own URL: `?production=`) with Start, the script review, its
 * revisions and state changes, and Approve, Ask for changes and Reject. Nothing is published by
 * her.
 */
export function ProductionsPage() {
  const name = usePersonaName();
  const now = useNow();
  const drawer = useDrawer('production');
  const list = useQuery(productionListQuery());
  const unsupported = list.isError && isRouteUnsupported(list.error);

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Productions</h1>
          <p className="y-sub">
            Short videos {name} works on: she proposes video ideas, and research for a video starts
            only when you start it (an accepted idea, or a new video on your own topic). Then a
            script with marked facts and sources, a fact check and filters, and your review. Nothing
            is published by her.
          </p>
        </div>
        <div className="y-tools">
          <Link to="/content" className="y-btn" data-variant="ghost">
            Back to Content
          </Link>
        </div>
      </div>
      {!unsupported && <NewProductionForm onOpen={drawer.open} />}
      {unsupported ? (
        <ProductionsNeedNewerCore />
      ) : list.isError ? (
        <LoadFailed what="The productions" error={list.error} onRetry={() => void list.refetch()} />
      ) : list.isPending ? (
        <section className="y-sec">
          <h2 className="y-h2">Waiting for you</h2>
          <SkeletonRows rows={3} label="Loading the productions" />
        </section>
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
      {drawer.openId !== null && !unsupported && (
        <DetailDrawer overlay label={`Production ${drawer.openId}`} onClose={drawer.close}>
          <ProductionPanel id={drawer.openId} />
        </DetailDrawer>
      )}
    </div>
  );
}

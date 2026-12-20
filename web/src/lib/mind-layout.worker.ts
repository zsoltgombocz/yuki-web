import {
  createLayoutState,
  handleLayoutMessage,
  type LayoutRequest,
  type LayoutResponse,
} from './mind-layout';
import { browserClock } from './clock';

/** The worker global, typed by what this file uses (the page's lib is DOM, not WebWorker). */
interface WorkerScope {
  onmessage: ((ev: MessageEvent<LayoutRequest>) => void) | null;
  postMessage(msg: LayoutResponse, transfer: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
const state = createLayoutState(() => browserClock.now());

scope.onmessage = (ev) => {
  const out = handleLayoutMessage(state, ev.data);
  if (out !== null) scope.postMessage(out, [out.xy.buffer]);
};

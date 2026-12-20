/*
 * graphology-layout-forceatlas2 ships types for its graph-level API only. The layout worker calls
 * its single-iteration function directly, on matrices it keeps between calls.
 */
declare module 'graphology-layout-forceatlas2/iterate.js' {
  import type { ForceAtlas2Settings } from 'graphology-layout-forceatlas2';

  /** Runs one ForceAtlas2 iteration over the node and edge matrices, in place. */
  export default function iterate(
    settings: Required<ForceAtlas2Settings>,
    nodes: Float32Array,
    edges: Float32Array,
  ): void;
}

import { create } from 'zustand';
import { initialState } from './router/initial';
import { createAudioSlice } from './router/slices/audio';
import { createEngineSlice } from './router/slices/engine';
import { createFeedsSlice } from './router/slices/feeds';
import { createIconsSlice } from './router/slices/icons';
import { createJournalSlice } from './router/slices/journal';
import { createMemorySlice } from './router/slices/memory';
import { createPatchSlice } from './router/slices/patch';
import { createResetSlice } from './router/slices/reset';
import { createSelectionSlice } from './router/slices/selection';
import { createShellSlice } from './router/slices/shell';
import { createStopSlice } from './router/slices/stop';
import { createTuningSlice } from './router/slices/tuning';
import { createUpdateSlice } from './router/slices/update';
import type { RouterState } from './router/types';

export { feedLiveness, type FeedLiveness, type RememberedFeedEntry } from './router/liveness';
export { findInPool } from './router/pure/processes';

/**
 * The store root: the composition point and nothing else.
 *
 * Every state field and action signature lives in `router/types/*`, every
 * action body in `router/slices/*`, the stateless helpers in `router/pure/*`,
 * and the module-level mutable guards — the restore claims, the icon asks, the
 * refresh gates, the reconciliation flight, the one assignment queue — in
 * `router/gates.ts`, where each of them is declared exactly once for the run.
 * Routing lands as you plug, so there is no staged plan to re-derive, and what
 * stays here is the single `create` call alone.
 */
export const useRouterStore = create<RouterState>((set, get) => ({
  ...initialState,
  ...createAudioSlice(set, get),
  ...createSelectionSlice(set, get),
  ...createPatchSlice(set, get),
  ...createStopSlice(set, get),
  ...createResetSlice(set, get),
  ...createFeedsSlice(set, get),
  ...createMemorySlice(set, get),
  ...createTuningSlice(set, get),
  ...createIconsSlice(set, get),
  ...createShellSlice(set, get),
  ...createUpdateSlice(set, get),
  ...createEngineSlice(set, get),
  ...createJournalSlice(set, get),
}));

import type { Viewer } from 'stickyflow/viewer';
import type { DraftState } from './draft';
import type { LiveDocument } from './live';
import { clearActiveBlock } from './palette/activeBlock';

// --- viewer instance cache --------------------------------------------------
// Obsidian re-runs a code-block processor on many events unrelated to the
// block's own text (typing elsewhere in the note, theme change, metadata
// updates, pane resize, a reading/editing mode switch), each time handing us a
// fresh `el` and a fresh render child. Without a cache, a new viewer is built
// every time and the reader's pan/zoom — plus any in-progress edit, its live
// preview, and the textarea caret — is thrown away. So the live viewer, its DOM
// subtree and the current edit state are kept in a module-level map keyed by
// note path + block start line; a re-render that resolves to the same key
// re-adopts the existing node (reconciling what it shows) instead of
// remounting. Refcounted, with a short deferred destroy, so the "tear down then
// immediately rebuild the same block" churn neither leaks nor thrashes.
/** The handle a bound canvas-gesture editing session exposes (see gestures.ts). */
export interface Gestures {
  /** Moves the selected shapes by (dx, dy). false when nothing movable is
   *  selected, so the caller can use the key for something else. */
  nudge(dx: number, dy: number): boolean;
  destroy(): void;
}

export interface CacheEntry {
  viewer: Viewer;
  rootEl: HTMLElement;
  mounts: number;
  destroyTimer: number | null;
  /** Tears down the canvas-navigation bridge (see `bindCanvasNav`). */
  unbindNav: () => void;
  /** Tears down the keyboard camera controls (see `bindKeyboardCamera`). */
  unbindKeyboard: () => void;
  /** Disconnects the ResizeObserver that auto-refits an un-touched camera. */
  unbindResize: () => void;
  /** Tears down the shape-to-note binding for the current mount (see noteLinks.ts). */
  unbindLinks: () => void;
  /** Set once the reader pans or zooms by hand; cleared by "Fit". While false,
   *  a block resize refits the diagram; once true, the camera is left alone. */
  cameraTouched: boolean;
  /** Diagram vs. SFL-source view — the per-block "Code" toggle. */
  showCode: boolean;
  /** In the editing split, whether the live-preview pane is collapsed so the
   *  textarea gets the whole box. */
  previewHidden: boolean;
  /** The block's text: the note's source, the Code view draft, and what the
   *  viewer shows. Kept here so an in-progress edit survives re-render churn.
   *  Changed only through its methods (see draft.ts). */
  doc: DraftState;
  /** Debounce handle for pushing `draft` into the viewer as you type. */
  liveTimer: number | null;
  /** Last textarea caret + scroll, restored after a re-render swaps the node. */
  caret: { start: number; end: number; scrollTop: number } | null;
  /** Set on Save so the re-render it triggers puts focus back in the textarea. */
  refocusAfterSave: boolean;
  /** Canvas gesture editing (see gestures.ts); bound only in an editable note. */
  editing: Gestures | null;
  /** The binding runtime of a live diagram (see live.ts); null when the setting is off. */
  live: LiveDocument | null;
  /** In an editable note: whether a live diagram's components take presses (Run) or the canvas gestures do (Edit). */
  liveRun: boolean;
  /** Commits a gesture's new text through the current mount; null when the
   *  note isn't editable. Returns an error message, or null on success. */
  commit: ((next: string, selectIds: string[]) => string | null) | null;
}

export const viewerCache = new Map<string, CacheEntry>();
export const DESTROY_GRACE_MS = 1500;
export const LIVE_PREVIEW_DEBOUNCE_MS = 250;

function hash32(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h) ^ input.charCodeAt(i);
  }
  return (h >>> 0).toString(36);
}

export function cacheKey(sourcePath: string, lineStart: number | undefined, source: string): string {
  // The block's start line is the stable identity across re-renders. Only when
  // it's unavailable (section info not ready) fall back to a source hash.
  return `${sourcePath}::${lineStart != null ? `L${lineStart}` : `H${hash32(source)}`}`;
}

export function destroyEntry(key: string, entry: CacheEntry): void {
  if (entry.destroyTimer !== null) {
    window.clearTimeout(entry.destroyTimer);
  }
  if (entry.liveTimer !== null) {
    window.clearTimeout(entry.liveTimer);
  }
  entry.unbindNav();
  entry.unbindKeyboard();
  entry.unbindResize();
  entry.unbindLinks();
  entry.editing?.destroy();
  entry.live?.destroy();
  entry.viewer.destroy();
  entry.rootEl.remove();
  viewerCache.delete(key);
  clearActiveBlock(key);
}

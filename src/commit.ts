// --- how an edit lands ------------------------------------------------------------
// A palette command or a canvas gesture produces new SFL text for a block. This
// module decides where that text goes: straight into the note when there's no
// pending Code view draft (written through `write`, then the draft is marked
// saved), or into the draft when there is one. It only reads the block's cache
// entry and the two injected functions, so it needs neither Obsidian's App nor
// the post-processor context. The note write itself stays in writeBack.ts.
import type { CacheEntry } from './cache';
import { showSource } from './live';
import { renderError } from './render';
import type { SaveResult } from './writeBack';

export interface CommitterOptions {
  /** The block's cache entry; its document, viewer and view flags are read at
   *  call time, so a later mount of the same block sees current state. */
  entry: Pick<CacheEntry, 'doc' | 'viewer' | 'live' | 'showCode' | 'previewHidden'>;
  /** Whether the note is open in editing mode. Reading mode blocks every edit. */
  editable: boolean;
  /** Writes `next` into the note in place of `source` (see writeBlockSource). */
  write: (source: string, next: string) => SaveResult;
  /** Re-syncs the Code view, toolbar and panes after the draft or view changed. */
  reconcile: () => void;
}

export interface Committer {
  /** null when edits can be applied, else why not. */
  blockedReason: () => string | null;
  /** Validates and applies `next`, then selects `selectIds`; `flash` highlights
   *  the change. Returns an error message, or null on success. */
  commit: (next: string, selectIds: string[], flash: boolean) => string | null;
}

export function createCommitter(options: CommitterOptions): Committer {
  const { entry, editable, write, reconcile } = options;

  const blockedReason = (): string | null => {
    if (!editable) {
      return 'Open this note in editing mode to change the diagram.';
    }
    if (entry.doc.isDirty() && !entry.showCode) {
      return 'This block has unsaved edits in its Code view. Save or revert them first.';
    }
    return null;
  };

  const commit = (next: string, selectIds: string[], flash: boolean): string | null => {
    const blocked = blockedReason();
    if (blocked) {
      return blocked;
    }
    const parseError = renderError(next);
    if (parseError) {
      return `Couldn't apply that: ${parseError}`;
    }
    if (entry.doc.isDirty()) {
      entry.doc.edit(next);
    } else {
      const result = write(entry.doc.source, next);
      if (!result.ok) {
        return result.message;
      }
      entry.doc.saved(result.source);
      next = result.source;
    }
    // Show the change right away instead of waiting for the note's
    // re-render (which then finds the viewer already up to date).
    if (!entry.showCode || !entry.previewHidden) {
      showSource(entry, { source: next, highlightChanges: flash });
      entry.doc.showing(next);
    }
    reconcile();
    entry.viewer.select(selectIds);
    return null;
  };

  return { blockedReason, commit };
}

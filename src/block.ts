// --- render child ------------------------------------------------------------
// One `SflBlock` per rendered ```sfl fence. Desktop gets the interactive
// viewer (re-adopted from the cache across re-renders) plus header, toolbar and
// Code view; mobile and export contexts get the static SVG.
import { type App, type MarkdownPostProcessorContext, MarkdownRenderChild, Platform } from 'obsidian';
import type { Viewer } from 'stickyflow/viewer';
import { type CacheEntry, cacheKey, DESTROY_GRACE_MS, destroyEntry, viewerCache } from './cache';
import { zoomBy } from './camera';
import { createCommitter } from './commit';
import { buildCodeView } from './codeView/codeView';
import { DraftState } from './draft';
import { openExportMenu } from './export';
import { bindGestures } from './gestures';
import { bindNoteLinks } from './noteLinks';
import { attachLive, showSource } from './live';
import { type ActiveBlock, adoptActiveBlock, notifyActiveBlock, setActiveBlock } from './palette/activeBlock';
import { SflPreviewModal } from './previewModal';
import { errorMessage, isExportContext, renderStatic } from './render';
import type { SettingsReader } from './settings';
import { buildToolbar, DIAGRAM_HINT, makeIconButton, paintButton, selectionSummary } from './toolbar';
import { bindViewerCamera, mountViewer } from './viewerMount';
import { editableEditorForNote, writeBlockSource } from './writeBack';

// How long after a mount the pane's mode is read once more (see mountInteractive).
const MODE_SETTLE_MS = 400;

export class SflBlock extends MarkdownRenderChild {
  private key: string | null = null;

  constructor(
    containerEl: HTMLElement,
    private readonly source: string,
    private readonly ctx: MarkdownPostProcessorContext,
    private readonly app: App,
    private readonly openPalette: () => void,
    private readonly getSettings: SettingsReader,
  ) {
    super(containerEl);
  }

  onload(): void {
    const container = this.containerEl;
    container.addClass('sfl-preview');

    if (Platform.isMobile || isExportContext(container)) {
      renderStatic(container, this.source, this.getSettings().liveDocuments);
      return;
    }

    const key = cacheKey(this.ctx.sourcePath, this.ctx.getSectionInfo(container)?.lineStart, this.source);
    this.key = key;

    const cached = viewerCache.get(key);
    if (cached) {
      if (cached.destroyTimer !== null) {
        window.clearTimeout(cached.destroyTimer);
        cached.destroyTimer = null;
      }
      cached.mounts++;
      // The block's text changed underneath this viewer (edited by hand in the
      // note, a sync, a git checkout). Follow it; a clean draft follows too, a
      // dirty one is left for the Save guard to reconcile.
      cached.doc.followNote(this.source);
      this.mountInteractive(container, cached, key);
      return;
    }

    const rootEl = createDiv('sfl-viewer-root');
    let viewer: Viewer;
    try {
      viewer = mountViewer(rootEl, {
        source: this.source,
        diagramId: key,
        app: this.app,
        sourcePath: this.ctx.sourcePath,
      });
    } catch (error) {
      rootEl.remove();
      this.key = null;
      container.createEl('pre', { cls: 'sfl-preview-error', text: `SFL parse error: ${errorMessage(error)}` });
      return;
    }

    const settings = this.getSettings();
    const entry: CacheEntry = {
      viewer,
      rootEl,
      mounts: 1,
      destroyTimer: null,
      unbindNav: () => {},
      unbindKeyboard: () => {},
      unbindResize: () => {},
      unbindLinks: () => {},
      cameraTouched: false,
      showCode: settings.startInCode,
      // The editing split is textarea-only unless the settings say otherwise:
      // you open Code to write SFL, and reveal the render with "Show preview".
      previewHidden: !settings.previewWithCode,
      doc: new DraftState(this.source),
      liveTimer: null,
      caret: null,
      refocusAfterSave: false,
      editing: null,
      commit: null,
      live: attachLive(viewer, this.source, { isOn: () => this.getSettings().liveDocuments }),
      liveRun: true,
    };
    const unbinds = bindViewerCamera(rootEl, entry);
    entry.unbindNav = unbinds.unbindNav;
    entry.unbindKeyboard = unbinds.unbindKeyboard;
    entry.unbindResize = unbinds.unbindResize;

    viewerCache.set(key, entry);
    this.mountInteractive(container, entry, key);
  }

  private mountInteractive(container: HTMLElement, entry: CacheEntry, key: string): void {
    container.addClass('sfl-preview--interactive');

    const editable = editableEditorForNote(this.app, this.ctx.sourcePath, container) !== null;
    // A block drawn while its pane switches between Reading and editing can
    // read the mode the pane is leaving. Once the switch has settled (a layout
    // change, or a moment after the mount when none follows), a block that got
    // it wrong is mounted again.
    const recheck = (): void => {
      if ((editableEditorForNote(this.app, this.ctx.sourcePath, container) !== null) !== editable) {
        this.unload();
        container.empty();
        this.load();
      }
    };
    this.registerEvent(this.app.workspace.on('layout-change', recheck));
    const settle = window.setTimeout(recheck, MODE_SETTLE_MS);
    this.register(() => window.clearTimeout(settle));

    const header = container.createDiv('sfl-header');
    const info = header.createDiv('sfl-header-info');
    container.append(entry.rootEl);

    // reconcile() is the single place that decides what the viewer shows and
    // which panes are visible, from the current entry state. Declared before
    // buildCodeView so its handlers can call it; called once at the end.
    function reconcile(): void {
      const splitEditing = entry.showCode && editable;
      const previewOn = splitEditing && !entry.previewHidden;
      // With the live preview on, show the draft when it parses; when it
      // doesn't, hold the last good render rather than snapping back to the
      // saved source on every half-typed keystroke. With the preview collapsed
      // (or in Diagram view) the viewer isn't visible, so leave it be — it's
      // refreshed the moment it's shown again. Diagram view always shows
      // exactly what's in the note.
      let want = entry.doc.source;
      if (previewOn) {
        want = entry.doc.draftValid ? entry.doc.draft : entry.doc.rendered;
      } else if (splitEditing) {
        want = entry.doc.rendered;
      }
      if (want !== entry.doc.rendered) {
        try {
          showSource(entry, { source: want });
          entry.doc.showing(want);
        } catch {
          /* keep the last good render; parse errors surface in the code view */
        }
      }
      const diagramVisible = !entry.showCode || previewOn;
      entry.rootEl.hidden = !diagramVisible;
      // The viewer paints resize handles and quick-duplicate bubbles on every
      // selection; they're only meaningful where gestures edit (see styles.css).
      container.toggleClass('is-editing', editable);
      codeView.setMode(entry.showCode, splitEditing, entry.previewHidden);
      if (entry.showCode) {
        codeView.refresh();
      }
      toolbar.sync(entry.showCode, diagramVisible);
      toolbar.setDirty(entry.doc.isDirty());
      // Editing gestures and a live diagram's components share the pointer; the Run/Edit button picks one (see live.ts).
      entry.live?.setEnabled(!editable || entry.liveRun);
      runButton.hidden = !(editable && entry.live?.isLive() === true);
      paintInfo();
    }

    const codeView = buildCodeView(container, entry, {
      save: editable ? (text) => writeBlockSource(this.app, this.ctx, container, entry.doc.source, text) : null,
      reconcile,
      register: (cleanup) => this.register(cleanup),
    });

    function paintInfo(): void {
      const summary = selectionSummary(entry.viewer.getSelection());
      if (summary) {
        info.setText(summary);
        info.removeClass('is-hint');
        return;
      }
      info.addClass('is-hint');
      info.setText(
        !entry.showCode
          ? DIAGRAM_HINT
          : editable
            ? 'Editing — Save writes the block back into the note'
            : 'Read-only — open this note in editing mode to change it',
      );
    }

    const toolbar = buildToolbar({
      codeShown: entry.showCode,
      onZoomOut: () => {
        entry.cameraTouched = true;
        zoomBy(entry.viewer, 1 / 1.2);
      },
      onZoomIn: () => {
        entry.cameraTouched = true;
        zoomBy(entry.viewer, 1.2);
      },
      onFit: () => {
        entry.cameraTouched = false;
        entry.viewer.fit();
      },
      onExpand: () => {
        new SflPreviewModal(this.app, entry.doc.rendered, `${key}:modal`, this.ctx.sourcePath, this.getSettings).open();
      },
      onExport: (event) =>
        openExportMenu(event, {
          app: this.app,
          viewer: entry.viewer,
          source: entry.doc.rendered,
          sourcePath: this.ctx.sourcePath,
          container,
          getSettings: this.getSettings,
        }),
      onToggleCode: () => {
        entry.showCode = !entry.showCode;
        reconcile();
      },
      onPalette: editable
        ? () => {
            setActiveBlock(palette);
            this.openPalette();
          }
        : null,
    });
    header.append(toolbar.bar);
    // Shown in editing mode for a live diagram only (see reconcile). It names the mode it is in.
    const paintRun = (): void => {
      paintButton(
        runButton,
        entry.liveRun ? 'play' : 'pencil',
        entry.liveRun ? 'Run' : 'Edit',
        entry.liveRun
          ? 'Components respond to clicks. Click to drag and edit the shapes instead'
          : 'Drag and edit the shapes. Click to let the components respond instead',
      );
    };
    const runButton = makeIconButton(toolbar.bar, 'play', 'Run', 'Run', () => {
      entry.liveRun = !entry.liveRun;
      paintRun();
      reconcile();
    });
    paintRun();

    // Edits from the palette or a canvas gesture land through the committer
    // (see commit.ts): into the note, or into the Code view draft.
    const committer = createCommitter({
      entry,
      editable,
      write: (source, next) => writeBlockSource(this.app, this.ctx, container, source, next),
      reconcile,
    });
    const { blockedReason, commit } = committer;

    // Canvas gestures: one binding per viewer, kept on the cache entry across
    // re-renders; each mount supplies the commit they report to.
    entry.commit = editable ? (next, selectIds) => commit(next, selectIds, false) : null;
    if (editable && !entry.editing) {
      entry.editing = bindGestures(entry);
    } else if (!editable && entry.editing) {
      entry.editing.destroy();
      entry.editing = null;
    }

    // The palette's handle on this block (see palette/activeBlock.ts).
    const palette: ActiveBlock = {
      key,
      noteName: this.ctx.sourcePath.split('/').pop()?.replace(/\.md$/, '') ?? this.ctx.sourcePath,
      viewer: entry.viewer,
      text: () => entry.doc.draft,
      blockedReason,
      apply: commit,
    };
    adoptActiveBlock(palette);

    // Shapes that name a note open it (noteLinks.ts). Rebound on every mount,
    // since the header is new each time; the previous binding is released first.
    entry.unbindLinks();
    entry.unbindLinks = bindNoteLinks({
      app: this.app,
      viewer: entry.viewer,
      root: entry.rootEl,
      sourcePath: this.ctx.sourcePath,
      getSettings: this.getSettings,
      anchor: info,
    });

    reconcile();
    // Unsubscribe on this child's unload; a child that re-adopts a cached
    // viewer registers its own listener the same way.
    this.register(entry.viewer.on('selectionChange', paintInfo));
    this.register(
      entry.viewer.on('selectionChange', () => {
        if (editable && entry.viewer.getSelection().length > 0) {
          setActiveBlock(palette);
        } else {
          notifyActiveBlock(key);
        }
      }),
    );
  }

  onunload(): void {
    if (this.key === null) {
      return;
    }
    const entry = viewerCache.get(this.key);
    if (!entry) {
      return;
    }
    entry.mounts = Math.max(0, entry.mounts - 1);
    if (entry.mounts > 0) {
      return;
    }
    const key = this.key;
    entry.destroyTimer = window.setTimeout(() => {
      const current = viewerCache.get(key);
      if (current && current.mounts === 0) {
        destroyEntry(key, current);
      }
    }, DESTROY_GRACE_MS);
  }
}

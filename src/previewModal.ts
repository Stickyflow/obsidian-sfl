import { type App, Modal } from 'obsidian';
import type { Viewer } from 'stickyflow/viewer';
import { type CameraState, zoomBy } from './camera';
import { attachLive, type LiveDocument } from './live';
import { openExportMenu } from './export';
import { bindNoteLinks } from './noteLinks';
import { errorMessage } from './render';
import type { SettingsReader } from './settings';
import { DIAGRAM_HINT, makeIconButton, selectionSummary } from './toolbar';
import { bindViewerCamera, type CameraUnbinds, mountViewer } from './viewerMount';

// --- bigger preview modal -----------------------------------------------------
// The header's "Expand" button pops the diagram open in a near-fullscreen
// modal for a closer look: pan, zoom, click-to-select, nothing else. No Code
// view, no Save/Revert, no write-back. It mounts its own `Viewer` over a
// snapshot of the SFL text that was on screen when it opened, and tears that
// viewer down on close; it doesn't track further edits to the block while
// it's open, so reopen it to see a newer draft.
export class SflPreviewModal extends Modal {
  private cleanup: (() => void) | null = null;

  constructor(
    app: App,
    private readonly source: string,
    private readonly diagramId: string,
    private readonly sourcePath: string,
    private readonly getSettings: SettingsReader,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass('sfl-preview-modal');
    this.setTitle('Diagram preview');
    this.contentEl.addClass('sfl-preview-modal-content');

    const header = this.contentEl.createDiv('sfl-header');
    const info = header.createDiv('sfl-header-info');
    info.addClass('is-hint');
    info.setText(DIAGRAM_HINT);
    const toolbar = header.createDiv('sfl-toolbar');

    const rootEl = this.contentEl.createDiv('sfl-viewer-root');

    let viewer: Viewer;
    try {
      viewer = mountViewer(rootEl, {
        source: this.source,
        diagramId: this.diagramId,
        app: this.app,
        sourcePath: this.sourcePath,
      });
    } catch (error) {
      rootEl.createEl('pre', { cls: 'sfl-preview-error', text: `SFL parse error: ${errorMessage(error)}` });
      return;
    }

    // A preview only looks: its components always take presses (no canvas editing here).
    const live: LiveDocument | null = attachLive(viewer, this.source, {
      isOn: () => this.getSettings().liveDocuments,
    });
    const camera: CameraState = { viewer, cameraTouched: false };
    makeIconButton(toolbar, 'zoom-out', '', 'Zoom out', () => {
      camera.cameraTouched = true;
      zoomBy(viewer, 1 / 1.2);
    });
    makeIconButton(toolbar, 'zoom-in', '', 'Zoom in', () => {
      camera.cameraTouched = true;
      zoomBy(viewer, 1.2);
    });
    makeIconButton(toolbar, 'maximize', 'Fit', 'Fit diagram to view', () => {
      camera.cameraTouched = false;
      viewer.fit();
    });
    makeIconButton(toolbar, 'download', '', 'Copy or save this diagram', (event) =>
      openExportMenu(event, {
        app: this.app,
        viewer,
        source: this.source,
        sourcePath: this.sourcePath,
        container: this.contentEl,
        getSettings: this.getSettings,
      }),
    );

    const paintInfo = (): void => {
      const summary = selectionSummary(viewer.getSelection());
      if (summary) {
        info.setText(summary);
        info.removeClass('is-hint');
        return;
      }
      info.addClass('is-hint');
      info.setText(DIAGRAM_HINT);
    };

    const unbinds: CameraUnbinds = bindViewerCamera(rootEl, camera);
    const unsubscribeSelection = viewer.on('selectionChange', paintInfo);
    const unbindLinks = bindNoteLinks({
      app: this.app,
      viewer,
      root: rootEl,
      sourcePath: this.sourcePath,
      getSettings: this.getSettings,
      anchor: info,
      onOpen: () => this.close(),
    });

    this.cleanup = () => {
      unbindLinks();
      unsubscribeSelection();
      unbinds.unbindNav();
      unbinds.unbindKeyboard();
      unbinds.unbindResize();
      live?.destroy();
      viewer.destroy();
    };

    window.setTimeout(() => rootEl.focus({ preventScroll: true }), 0);
  }

  onClose(): void {
    this.cleanup?.();
    this.cleanup = null;
    this.contentEl.empty();
  }
}

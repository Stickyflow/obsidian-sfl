// --- shared viewer mount ----------------------------------------------------
// The interactive viewer setup used by the block (block.ts) and the expanded
// preview modal (previewModal.ts). Two steps, because the caller builds its
// own camera state (a CacheEntry, or a bare CameraState) around the viewer
// in between: `mountViewer` creates the viewer and fits it once ready,
// `bindViewerCamera` wires canvas pan/zoom, the keyboard camera and the
// resize refit, and returns the teardown functions.
import type { App } from 'obsidian';
import { createViewer, type Viewer } from 'stickyflow/viewer';
import { vaultAssetResolver } from './assets';
import { bindCanvasNav, bindKeyboardCamera, type CameraState } from './camera';

export interface ViewerMountOptions {
  source: string;
  diagramId: string;
  app: App;
  sourcePath: string;
}

export interface CameraUnbinds {
  unbindNav: () => void;
  unbindKeyboard: () => void;
  unbindResize: () => void;
}

// Throws when the SFL source does not parse; the caller handles that.
export function mountViewer(rootEl: HTMLElement, options: ViewerMountOptions): Viewer {
  const viewer = createViewer({
    container: rootEl,
    source: options.source,
    interactive: true,
    selectable: true,
    diagramId: options.diagramId,
    resolveAsset: vaultAssetResolver(options.app, options.sourcePath),
  });
  viewer.on('ready', () => viewer.fit());
  return viewer;
}

// Binds the camera controls to `state.viewer`. A real pan or zoom sets
// `state.cameraTouched`; until then a resize of `rootEl` refits the diagram.
export function bindViewerCamera(rootEl: HTMLElement, state: CameraState): CameraUnbinds {
  const unbindNav = bindCanvasNav(state.viewer, () => {
    state.cameraTouched = true;
  });
  const unbindKeyboard = bindKeyboardCamera(rootEl, state);
  const resizeObserver = new ResizeObserver(() => {
    if (!state.cameraTouched) {
      state.viewer.fit();
    }
  });
  resizeObserver.observe(rootEl);
  return { unbindNav, unbindKeyboard, unbindResize: () => resizeObserver.disconnect() };
}

// --- export a diagram out of the note ------------------------------------------
// The export button in a block's header (and in the Expand modal) opens a menu:
// copy the diagram to the clipboard as PNG or SVG, or save either file into the
// vault where Obsidian puts the note's attachments, with an embed link copied
// for pasting. Desktop only, like the viewer itself.
//
// The viewer's export methods read its live viewBox, which follows the reader's
// pan and zoom. `exportAtNaturalView` swaps the diagram's natural viewBox in for
// the moment those methods read it, so a file always shows the whole diagram.
// Both methods read the DOM synchronously before their first await, so the
// reader's own viewBox is restored before anything can paint.
import { type App, Menu, Notice } from 'obsidian';
import { render } from 'stickyflow';
import type { Viewer, ViewerImageExportOptions } from 'stickyflow/viewer';
import { errorMessage } from './render';
import type { SettingsReader } from './settings';

export interface ExportContext {
  app: App;
  viewer: Viewer;
  /** The SFL the viewer is showing now (its natural size comes from this). */
  source: string;
  sourcePath: string;
  /** The element the diagram sits in; its background is the PNG background. */
  container: HTMLElement;
  getSettings: SettingsReader;
}

// --- pure helpers ---------------------------------------------------------------

/** `<note base name>-diagram.<extension>`, e.g. `Ideas-diagram.png`. */
export function diagramFileName(sourcePath: string, extension: 'png' | 'svg'): string {
  const file = sourcePath.split('/').pop() ?? '';
  const base = file.replace(/\.md$/i, '') || 'diagram';
  return `${base}-diagram.${extension}`;
}

/** The computed container colour, unless it is transparent; then the theme's
 *  `--background-primary` from the body. undefined when neither is set. */
export function pickBackground(containerColor: string, themeBackground: string): string | undefined {
  const transparent = ['', 'transparent', 'rgba(0, 0, 0, 0)'].includes(containerColor);
  if (!transparent) {
    return containerColor;
  }
  return themeBackground.trim() || undefined;
}

export function themeBackground(container: HTMLElement): string | undefined {
  return pickBackground(
    getComputedStyle(container).backgroundColor,
    getComputedStyle(document.body).getPropertyValue('--background-primary'),
  );
}

/** The viewBox of the diagram at its natural size, as the viewer mounted it. */
export function naturalViewBox(source: string): string | null {
  try {
    const doc = new DOMParser().parseFromString(render(source).svg, 'image/svg+xml');
    return doc.documentElement.getAttribute('viewBox');
  } catch {
    return null;
  }
}

// --- camera-independent export ----------------------------------------------------

function exportAtNaturalView<T>(context: ExportContext, run: () => T): T {
  const svg = context.viewer.svg;
  const live = svg.getAttribute('viewBox');
  const natural = naturalViewBox(context.source);
  if (natural === null) {
    return run();
  }
  svg.setAttribute('viewBox', natural);
  try {
    return run();
  } finally {
    if (live === null) {
      svg.removeAttribute('viewBox');
    } else {
      svg.setAttribute('viewBox', live);
    }
  }
}

/** Runs work() now and turns a synchronous throw into a rejection. */
function attempt<T>(work: () => T | Promise<T>): Promise<T> {
  return new Promise<T>((resolve) => resolve(work()));
}

function exportSvgText(context: ExportContext): Promise<string> {
  return attempt(() => exportAtNaturalView(context, () => context.viewer.exportSvg()));
}

function exportPng(context: ExportContext): Promise<Blob> {
  const settings = context.getSettings();
  const options: ViewerImageExportOptions = { format: 'png', scale: settings.exportScale };
  if (!settings.exportTransparent) {
    const background = themeBackground(context.container);
    if (background) {
      options.backgroundColor = background;
    }
  }
  return attempt(() => exportAtNaturalView(context, () => context.viewer.exportImage(options)));
}

// --- the four actions -----------------------------------------------------------
// Each action reports its own outcome with a Notice and never rejects.

function notify(message: string): void {
  new Notice(message);
}

function failure(what: string): (error: unknown) => void {
  return (error) => notify(`Could not ${what}: ${errorMessage(error)}`);
}

export function copyAsPng(context: ExportContext): Promise<void> {
  return exportPng(context)
    .then((blob) => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]))
    .then(() => notify('Diagram copied as PNG'), failure('copy the diagram as PNG'));
}

export function copyAsSvg(context: ExportContext): Promise<void> {
  return exportSvgText(context)
    .then((svg) => navigator.clipboard.writeText(svg))
    .then(() => notify('Diagram copied as SVG'), failure('copy the diagram as SVG'));
}

// Writes the file into the vault, then copies its embed link. A clipboard
// failure is reported next to the save, so it never hides that the file exists.
function saveToVault(context: ExportContext, extension: 'png' | 'svg', data: ArrayBuffer | string): Promise<void> {
  const { app, sourcePath } = context;
  const name = diagramFileName(sourcePath, extension);
  return app.fileManager
    .getAvailablePathForAttachment(name, sourcePath)
    .then((path) => {
      const written = typeof data === 'string' ? app.vault.create(path, data) : app.vault.createBinary(path, data);
      return written.then(() => path);
    })
    .then((path) => {
      const embed = `![[${path.split('/').pop() ?? path}]]`;
      return attempt(() => navigator.clipboard.writeText(embed)).then(
        () => notify(`Saved ${path}. Embed link copied.`),
        () => notify(`Saved ${path}. Could not copy the embed link.`),
      );
    })
    .catch(failure(`save the diagram as ${extension.toUpperCase()}`));
}

export function savePng(context: ExportContext): Promise<void> {
  return exportPng(context)
    .then((blob) => blob.arrayBuffer())
    .then((data) => saveToVault(context, 'png', data), failure('save the diagram as PNG'));
}

export function saveSvg(context: ExportContext): Promise<void> {
  return exportSvgText(context).then(
    (svg) => saveToVault(context, 'svg', svg),
    failure('save the diagram as SVG'),
  );
}

// --- the menu ----------------------------------------------------------------------

export function openExportMenu(event: MouseEvent, context: ExportContext): void {
  const menu = new Menu();
  menu.addItem((item) => item.setTitle('Copy as PNG').setIcon('copy').onClick(() => void copyAsPng(context)));
  menu.addItem((item) => item.setTitle('Copy as SVG').setIcon('copy').onClick(() => void copyAsSvg(context)));
  menu.addSeparator();
  menu.addItem((item) => item.setTitle('Save PNG to vault').setIcon('save').onClick(() => void savePng(context)));
  menu.addItem((item) => item.setTitle('Save SVG to vault').setIcon('save').onClick(() => void saveSvg(context)));
  menu.showAtMouseEvent(event);
}

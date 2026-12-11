// --- shapes that link to notes ----------------------------------------------------
// A canvas shape whose text names a note in the vault stands for that note. The
// name is the shape's text as written, resolved the way Obsidian resolves a
// [[link]]. Alt+click on such a shape opens the note (with Ctrl/Cmd, in a new
// tab). When exactly one such shape is selected, a small button after the
// selection summary does the same. Governed by the `noteLinks` setting, read at
// event time.
//
// bindNoteLinks binds one viewer and returns its unbind. The caller owns the
// lifetime: block.ts rebinds on every mount (the header is new each time) and
// unbinds when the cache entry is destroyed; previewModal.ts unbinds on close.
import type { App, TFile } from 'obsidian';
import type { OwnerRef, Viewer } from 'stickyflow/viewer';
import type { SettingsReader } from './settings';
import { makeIconButton } from './toolbar';

export interface NoteLink {
  /** The text to open: the shape's label, normalised. */
  linktext: string;
  /** The note's base name, for the button tooltip. */
  name: string;
}

export interface NoteLinkContext {
  app: App;
  viewer: Viewer;
  /** The element the viewer draws into, to read a shape's text from. */
  root: HTMLElement;
  /** The note the diagram sits in. */
  sourcePath: string;
  getSettings: SettingsReader;
  /** The header button goes right after this element (the header's info text). */
  anchor: HTMLElement;
  /** Runs after a link has been opened (the expanded modal closes itself here). */
  onOpen?: () => void;
}

// --- pure helpers -------------------------------------------------------------------

/** The shape's text on one line: line breaks become spaces, the ends are trimmed. */
export function normaliseLabel(label: string | undefined): string {
  return (label ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** The text of a canvas owner. The viewer reports it for the element that was
 *  hit, and a shape is drawn as more than one element of which only one carries
 *  the text, so a missing label is read from the drawing. */
export function ownerLabel(root: HTMLElement, owner: OwnerRef): string {
  const own = normaliseLabel(owner.label);
  if (own !== '') {
    return own;
  }
  for (const el of Array.from(root.querySelectorAll('[data-sf-id][aria-label]'))) {
    if (el.getAttribute('data-sf-id') === owner.id) {
      return normaliseLabel(el.getAttribute('aria-label') ?? '');
    }
  }
  return '';
}

/** The note a canvas owner stands for, or null. Links, unnamed shapes, names that
 *  resolve to no file, and the note the diagram sits in all give null. */
export function resolveNoteLink(app: App, root: HTMLElement, owner: OwnerRef, sourcePath: string): NoteLink | null {
  if (owner.role === 'link') {
    return null;
  }
  const linktext = ownerLabel(root, owner);
  if (linktext === '') {
    return null;
  }
  const file: TFile | null = app.metadataCache.getFirstLinkpathDest(linktext, sourcePath);
  if (!file || file.path === sourcePath) {
    return null;
  }
  return { linktext, name: file.basename };
}

// --- binding ------------------------------------------------------------------------

export function bindNoteLinks(ctx: NoteLinkContext): () => void {
  const { app, viewer, sourcePath } = ctx;
  let button: HTMLButtonElement | null = null;

  const enabled = (): boolean => ctx.getSettings().noteLinks;

  const open = (link: NoteLink, newTab: boolean): void => {
    void app.workspace.openLinkText(link.linktext, sourcePath, newTab);
    ctx.onOpen?.();
  };

  // Fires for a click that did not drag, with its modifiers. stickyflow does not
  // treat Alt as a selection modifier, so the shape is selected as a plain click
  // would select it; the note opens over the diagram. A click with no movement
  // never emits a move, so no canvas edit starts.
  const offClick = viewer.on('canvasObjectClick', (event) => {
    if (!event.modifiers.alt || !enabled()) {
      return;
    }
    const link = resolveNoteLink(app, ctx.root, event.owner, sourcePath);
    if (link) {
      open(link, event.modifiers.ctrl || event.modifiers.meta);
    }
  });

  const removeButton = (): void => {
    button?.remove();
    ctx.anchor.removeClass('has-note-link');
    button = null;
  };

  // Rebuilt on every selection change, so its tooltip always names the shape
  // that is selected. Also runs once at bind time: a re-adopted viewer keeps its
  // selection while the header is new.
  const paintSelection = (): void => {
    removeButton();
    const selection = viewer.getSelection();
    const link = enabled() && selection.length === 1 ? resolveNoteLink(app, ctx.root, selection[0], sourcePath) : null;
    const parent = ctx.anchor.parentElement;
    if (!link || !parent) {
      return;
    }
    const created = makeIconButton(parent, 'arrow-up-right', link.name, `Open ${link.name} (or Alt+click the shape)`, (event) => {
      if (enabled()) {
        open(link, event.ctrlKey || event.metaKey);
      }
    });
    created.addClass('sfl-note-link');
    ctx.anchor.after(created);
    ctx.anchor.addClass('has-note-link');
    button = created;
  };

  const offSelection = viewer.on('selectionChange', paintSelection);
  paintSelection();

  return () => {
    offClick();
    offSelection();
    removeButton();
  };
}

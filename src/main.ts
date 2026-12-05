// Renders fenced ```sfl code blocks as a live, interactive diagram using
// stickyflow.js's viewer tier (`createViewer` from `stickyflow/viewer` — pan,
// wheel zoom, click-to-select, hover). Desktop only: on mobile, and in export /
// print / PDF contexts, it falls back to the static `render()` → SVG path — the
// viewer needs a live, sized DOM, and its drag-pan would fight the note's own
// touch-scroll on a phone.
//
// A header bar carries the controls. The "Code" button flips a block between
// the diagram and its SFL source. When the note is in editing mode (Live
// Preview) that opens a split: the SFL in an editable textarea, with an
// optional *live* render of the draft above it (nothing is written to the note
// yet). "Save" commits the draft into the fenced block through the note's
// editor (one step on the undo stack); "Revert" drops it. In Reading mode the
// source is read-only. In editing mode the canvas is editable too: drag,
// resize, relink, text, delete and nudge gestures from
// `stickyflow/interaction` (gestures.ts), plus the SFL palette side panel.
//
// Layout:
//   main.ts              plugin entry: registers the ```sfl processor
//   block.ts             SflBlock, the per-fence render child (wires it all up)
//   cache.ts             viewer instance cache that survives re-renders
//   draft.ts             the block's text state: source, draft, validity, rendered
//   camera.ts            pan/zoom bridges and keyboard camera on the viewer
//   commit.ts            how an edit lands: into the note, or into the Code view draft
//   gestures.ts          canvas gesture editing (move, resize, relink, ...)
//   toolbar.ts           header buttons, hint and selection summary
//   previewModal.ts      the "Expand" bigger-preview modal
//   viewerMount.ts       viewer setup and camera bindings shared by block and modal
//   export.ts            the export menu: copy or save the diagram as PNG/SVG
//   noteLinks.ts         shapes named after a note: Alt+click and the header button open it
//   render.ts            static SVG fallback and parse-error helpers
//   writeBack.ts         Save: writing a draft into the note through the editor
//   live.ts              the binding runtime of a live diagram (data, components, handlers)
//   codeView/codeView.ts the Code view (read-only <pre> or editable textarea)
//   codeView/highlight.ts SFL syntax highlighting
//   codeView/ownerLines.ts canvas click to source-lines reveal
//   palette/paletteView.ts the SFL palette side panel (extend a diagram)
//   sfl/edits.ts         the SFL text transforms (shape and link edits)
//   sfl/ownerLines.ts    owner id to source-lines range (pure text, no DOM)
//   palette/activeBlock.ts which block the palette is working on
//   settings.ts          the settings, their defaults and the settings tab
//   insert.ts            the "Insert SFL diagram" command and its text planning
import { Platform, Plugin, type WorkspaceLeaf } from 'obsidian';
import { SflBlock } from './block';
import { destroyEntry, viewerCache } from './cache';
import { insertDiagram } from './insert';
import { PALETTE_VIEW_TYPE, SflPaletteView } from './palette/paletteView';
import {
  applySettings,
  clearAppliedSettings,
  DEFAULT_SETTINGS,
  readSettings,
  type SflSettings,
  SflSettingTab,
} from './settings';

export default class ObsidianSflPlugin extends Plugin {
  settings: SflSettings = { ...DEFAULT_SETTINGS };

  // No async/await here: the build targets es2018 without tslib helpers.
  onload(): Promise<void> {
    return this.loadData().then((stored) => {
      this.settings = readSettings(stored);
      this.start();
    });
  }

  private start(): void {
    applySettings(this.settings);
    this.addSettingTab(new SflSettingTab(this.app, this));

    this.registerMarkdownCodeBlockProcessor('sfl', (source, el, ctx) => {
      ctx.addChild(
        new SflBlock(
          el,
          source,
          ctx,
          this.app,
          () => this.openPalette(),
          () => this.settings,
        ),
      );
    });

    this.addCommand({
      id: 'insert-diagram',
      name: 'Insert SFL diagram',
      editorCallback: (editor) => insertDiagram(editor),
    });
    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu, editor) =>
        menu.addItem((item) =>
          item
            .setTitle('Insert SFL diagram')
            .setIcon('shapes')
            .onClick(() => insertDiagram(editor)),
        ),
      ),
    );

    // The palette only drives interactive (desktop) blocks.
    if (Platform.isMobile) {
      return;
    }
    this.registerView(PALETTE_VIEW_TYPE, (leaf) => new SflPaletteView(leaf));
    this.addRibbonIcon('shapes', 'Open SFL palette', () => this.openPalette());
    this.addCommand({
      id: 'open-palette',
      name: 'Open SFL palette',
      callback: () => this.openPalette(),
    });
  }

  // Not workspace.revealLeaf(): it's typed @since 1.7.2, newer than our
  // minAppVersion. Expanding the right sidebar and activating the leaf does
  // the same on every version we support.
  private openPalette(): void {
    const { workspace } = this.app;
    const reveal = (leaf: WorkspaceLeaf): void => {
      workspace.rightSplit.expand();
      workspace.setActiveLeaf(leaf, { focus: true });
    };
    const open = workspace.getLeavesOfType(PALETTE_VIEW_TYPE)[0];
    if (open) {
      reveal(open);
      return;
    }
    const leaf = workspace.getRightLeaf(false);
    void leaf?.setViewState({ type: PALETTE_VIEW_TYPE, active: true }).then(() => reveal(leaf));
  }

  saveSettings(): Promise<void> {
    return this.saveData(this.settings);
  }

  onunload(): void {
    clearAppliedSettings();
    // Snapshot — destroyEntry() deletes from viewerCache as it goes.
    for (const [key, entry] of [...viewerCache]) {
      destroyEntry(key, entry);
    }
  }
}

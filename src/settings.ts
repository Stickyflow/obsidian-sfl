// --- plugin settings ----------------------------------------------------------
// The one place that knows what can be configured. Everything else reads the
// current values through the `getSettings` accessor the plugin hands out, so a
// change in the settings tab reaches blocks that are already on screen.
import { type App, type Plugin, PluginSettingTab, Setting } from 'obsidian';

export interface SflSettings {
  /** Height in px a diagram block starts with (it stays resizable by hand). */
  blockHeight: number;
  /** Open a block on its SFL source instead of the rendered diagram. */
  startInCode: boolean;
  /** In the editing split, show the live preview above the textarea from the start. */
  previewWithCode: boolean;
  /** Pixel density of a PNG export: 1, 2 or 3 times the diagram's size. */
  exportScale: number;
  /** Export a PNG without a background instead of the theme's. */
  exportTransparent: boolean;
  /** A shape named after a note opens that note on Alt+click, and the header shows a button for it. */
  noteLinks: boolean;
  /** Run diagrams with data, components or handlers live in the note (see live.ts). */
  liveDocuments: boolean;
}

export const DEFAULT_SETTINGS: SflSettings = {
  blockHeight: 480,
  startInCode: false,
  previewWithCode: false,
  exportScale: 2,
  exportTransparent: false,
  noteLinks: true,
  liveDocuments: true,
};

export const BLOCK_HEIGHT = { min: 220, max: 1200, step: 20 };

export type SettingsReader = () => SflSettings;

/** What the settings tab needs from the plugin. */
export interface SettingsHost extends Plugin {
  settings: SflSettings;
  saveSettings(): Promise<void>;
}

// Stored data is merged over the defaults and then checked, so a hand-edited
// or older data.json can't put a block at a height of "tall" or a scale of 40.
export function readSettings(stored: unknown): SflSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(stored && typeof stored === 'object' ? stored : {}) } as SflSettings;
  const height = Number(merged.blockHeight);
  const scale = Math.round(Number(merged.exportScale));
  return {
    blockHeight: Number.isFinite(height)
      ? Math.min(BLOCK_HEIGHT.max, Math.max(BLOCK_HEIGHT.min, height))
      : DEFAULT_SETTINGS.blockHeight,
    startInCode: merged.startInCode === true,
    previewWithCode: merged.previewWithCode === true,
    exportScale: scale >= 1 && scale <= 3 ? scale : DEFAULT_SETTINGS.exportScale,
    exportTransparent: merged.exportTransparent === true,
    noteLinks: merged.noteLinks !== false,
    liveDocuments: merged.liveDocuments !== false,
  };
}

// The block height is a CSS variable on <body> (read in styles.css), so moving
// the slider resizes every block on screen that hasn't been resized by hand.
export function applySettings(settings: SflSettings): void {
  document.body.style.setProperty('--sfl-block-height', `${settings.blockHeight}px`);
}

export function clearAppliedSettings(): void {
  document.body.style.removeProperty('--sfl-block-height');
}

export class SflSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly host: SettingsHost,
  ) {
    super(app, host);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const settings = this.host.settings;
    const save = (): void => {
      applySettings(settings);
      void this.host.saveSettings();
    };

    new Setting(containerEl)
      .setName('Diagram height')
      .setDesc('How tall a diagram block is when a note opens, in pixels. You can still drag its bottom edge.')
      .addSlider((slider) =>
        slider
          .setLimits(BLOCK_HEIGHT.min, BLOCK_HEIGHT.max, BLOCK_HEIGHT.step)
          .setValue(settings.blockHeight)
          .setDynamicTooltip()
          .onChange((value) => {
            settings.blockHeight = value;
            save();
          }),
      )
      .addExtraButton((button) =>
        button
          .setIcon('rotate-ccw')
          .setTooltip('Back to the default height')
          .onClick(() => {
            settings.blockHeight = DEFAULT_SETTINGS.blockHeight;
            save();
            this.display();
          }),
      );

    new Setting(containerEl)
      .setName('Open blocks on their code')
      .setDesc('Show the SFL source first instead of the diagram. Applies to blocks opened from now on.')
      .addToggle((toggle) =>
        toggle.setValue(settings.startInCode).onChange((value) => {
          settings.startInCode = value;
          save();
        }),
      );

    new Setting(containerEl)
      .setName('Live preview next to the code')
      .setDesc('In editing mode, show the live preview above the code as soon as a block is switched to Code.')
      .addToggle((toggle) =>
        toggle.setValue(settings.previewWithCode).onChange((value) => {
          settings.previewWithCode = value;
          save();
        }),
      );

    new Setting(containerEl)
      .setName('Shapes link to notes')
      .setDesc('A shape named after a note opens that note on Alt+click, and the block header gets a button for it.')
      .addToggle((toggle) =>
        toggle.setValue(settings.noteLinks).onChange((value) => {
          settings.noteLinks = value;
          save();
        }),
      );

    new Setting(containerEl)
      .setName('Run live diagrams')
      .setDesc('Let diagrams with data, switches, sliders or buttons react in the note. Off, they are drawn as still pictures.')
      .addToggle((toggle) =>
        toggle.setValue(settings.liveDocuments).onChange((value) => {
          settings.liveDocuments = value;
          save();
        }),
      );

    new Setting(containerEl).setName('Export').setHeading();

    new Setting(containerEl)
      .setName('PNG resolution')
      .setDesc('How many pixels a PNG gets for each pixel of the diagram. Higher is sharper and larger.')
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ '1': '1x', '2': '2x (sharp on most screens)', '3': '3x (print, slides)' })
          .setValue(String(settings.exportScale))
          .onChange((value) => {
            settings.exportScale = Number(value);
            save();
          }),
      );

    new Setting(containerEl)
      .setName('Transparent PNG background')
      .setDesc("Leave the background out of a PNG. When off, a PNG gets the background color of your theme.")
      .addToggle((toggle) =>
        toggle.setValue(settings.exportTransparent).onChange((value) => {
          settings.exportTransparent = value;
          save();
        }),
      );
  }
}

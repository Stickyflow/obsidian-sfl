// --- the block's document state ----------------------------------------------
// Four values decide what a block's text is, and they are only ever changed
// through the methods below, so each rule is written once:
//   source     the SFL text in the note. Save writes it, Revert restores to it.
//   draft      the Code view's working copy. Equal to `source` when nothing is
//              pending; the palette and canvas gestures edit it while it is.
//   draftValid whether `draft` parses. Gates Save and the live preview.
//   rendered   the text the viewer is showing (`source`, or `draft` while the
//              live preview is on). Lets a re-render skip redundant updates.
// A draft is dirty when it differs from the source (`isDirty`).
export class DraftState {
  private sourceText: string;
  private draftText: string;
  private draftIsValid: boolean;
  private renderedText: string;

  /** A block starts out clean and showing its note text. */
  constructor(text: string) {
    this.sourceText = text;
    this.draftText = text;
    this.draftIsValid = true;
    this.renderedText = text;
  }

  get source(): string {
    return this.sourceText;
  }

  get draft(): string {
    return this.draftText;
  }

  get draftValid(): boolean {
    return this.draftIsValid;
  }

  get rendered(): string {
    return this.renderedText;
  }

  /** Whether a draft is pending, i.e. the draft differs from the note text. */
  isDirty(): boolean {
    return this.draftText !== this.sourceText;
  }

  /** The note's block text changed underneath a cached viewer (edited by hand,
   *  a sync, a git checkout). The source follows. A clean draft follows too; a
   *  dirty one is kept for the Save guard to reconcile. */
  followNote(text: string): void {
    if (text === this.sourceText) {
      return;
    }
    const draftWasClean = this.draftText === this.sourceText;
    this.sourceText = text;
    if (draftWasClean) {
      this.draftText = text;
      this.draftIsValid = true;
    }
  }

  /** A keystroke in the Code view. Only the text changes; its validity is
   *  re-checked by the live preview (see `checkDraft`). */
  typeDraft(text: string): void {
    this.draftText = text;
  }

  /** Records whether the draft parses, given the parse error (null when it
   *  parses). */
  checkDraft(parseError: string | null): void {
    this.draftIsValid = parseError === null;
  }

  /** A validated edit becomes the pending draft. */
  edit(text: string): void {
    this.draftText = text;
    this.draftIsValid = true;
  }

  /** Revert: the draft goes back to the note's text. */
  revert(): void {
    this.draftText = this.sourceText;
    this.draftIsValid = true;
  }

  /** A successful write to the note: the written text is both the source and
   *  the draft. */
  saved(text: string): void {
    this.sourceText = text;
    this.draftText = text;
    this.draftIsValid = true;
  }

  /** Records the text the viewer now shows. Call after a viewer update. */
  showing(text: string): void {
    this.renderedText = text;
  }
}

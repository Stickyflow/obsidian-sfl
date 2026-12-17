// --- writing the Code view's draft back into the note -------------------------
// The only place the plugin mutates a note. Everything goes through the note's
// own Editor so a Save is one step on the undo stack, and only when the note is
// open in editing mode; Reading mode has no editor and stays read-only.
import { type App, type Editor, type MarkdownPostProcessorContext, MarkdownView } from 'obsidian';
import { renderError } from './render';

const OPEN_FENCE = /^\s*(`{3,}|~{3,})\s*sfl\b/;
const CLOSE_FENCE = /^\s*(`{3,}|~{3,})\s*$/;

export type SaveResult = { ok: true; source: string } | { ok: false; message: string };

// The Editor for this note *if* it's open in editing mode. Reading-mode panes
// report `'preview'` and are treated as no editor, so Code view stays read-only.
// `block` is the element of the block that asks. While a pane switches mode its
// view can still report the mode it is leaving as the block is drawn, so for
// the pane that holds the block, where the block sits decides: in the editor it
// is editable, in the reading view that pane does not count.
export function editableEditorForNote(app: App, sourcePath: string, block?: HTMLElement): Editor | null {
  const inEditor = block !== undefined && block.closest('.markdown-source-view') !== null;
  const inReadingView = block !== undefined && block.closest('.markdown-reading-view') !== null;
  let other: Editor | null = null;
  for (const leaf of app.workspace.getLeavesOfType('markdown')) {
    const view = leaf.view;
    if (!(view instanceof MarkdownView) || view.file?.path !== sourcePath) {
      continue;
    }
    if (block !== undefined && view.containerEl.contains(block)) {
      if (inEditor) {
        return view.editor;
      }
      if (inReadingView) {
        continue;
      }
    }
    if (view.getMode() === 'source' && other === null) {
      other = view.editor;
    }
  }
  return other;
}

// Whole-body write-back: validate the new SFL, re-locate the fenced block,
// confirm it still looks like the block this edit started from (`source`),
// then replace just its body through the editor (lands on the undo stack).
// Returns the normalised source on success, or a message to show on failure.
export function writeBlockSource(
  app: App,
  ctx: MarkdownPostProcessorContext,
  container: HTMLElement,
  source: string,
  rawText: string,
): SaveResult {
  const next = rawText.replace(/\s+$/, '');
  if (next === source) {
    return { ok: true, source };
  }
  const parseError = renderError(next);
  if (parseError) {
    return { ok: false, message: `Won't save: ${parseError}` };
  }

  const editor = editableEditorForNote(app, ctx.sourcePath);
  if (!editor) {
    return { ok: false, message: 'Open this note in an editing pane to save.' };
  }
  const span = locateBlock(ctx, container, editor, source);
  if (span === 'missing') {
    return { ok: false, message: "Couldn't locate this block in the note. Reopen it and try again." };
  }
  if (span === 'ambiguous') {
    return { ok: false, message: 'Several identical blocks are in this note, so Save cannot tell which one to write.' };
  }
  const { lineStart, lineEnd, prefix } = span;
  if (lineEnd >= editor.lineCount()) {
    return { ok: false, message: 'The note changed underneath this block. Reopen it and try again.' };
  }
  const open = unquote(editor.getLine(lineStart), prefix);
  const close = unquote(editor.getLine(lineEnd), prefix);
  const currentBody = bodyLines(editor, lineStart, lineEnd, prefix);
  if (
    open === null ||
    close === null ||
    !OPEN_FENCE.test(open) ||
    !CLOSE_FENCE.test(close) ||
    currentBody === null ||
    currentBody.replace(/\s+$/, '') !== source.replace(/\s+$/, '')
  ) {
    return { ok: false, message: 'The note changed underneath this block. Reopen it and try again.' };
  }

  // Every written line keeps the quote markers of the fence ("> ", "> > "), so the block stays in its callout.
  const written = next
    .split('\n')
    .map((line) => (line === '' ? prefix.trimEnd() : prefix + line))
    .join('\n');
  editor.replaceRange(`${written}\n`, { line: lineStart + 1, ch: 0 }, { line: lineEnd, ch: 0 });
  return { ok: true, source: next };
}

// The quote markers in front of a line: '' for a plain line, '> ' inside a callout, '> > ' in a nested one.
const QUOTE_PREFIX = /^((?:[ \t]*>[ \t]?)+)/;

function quotePrefix(line: string): string {
  return QUOTE_PREFIX.exec(line)?.[1] ?? '';
}

// The text of a line without its quote prefix, or null when the line does not carry it.
// A quoted blank line may have lost its trailing space (">"), it reads as ''.
function unquote(line: string, prefix: string): string | null {
  if (prefix === '') {
    return line;
  }
  if (line.startsWith(prefix)) {
    return line.slice(prefix.length);
  }
  if (line.trimEnd() === prefix.trimEnd()) {
    return '';
  }
  return null;
}

// The body lines between the fences, without the prefix; null if a line lacks it.
function bodyLines(editor: Editor, lineStart: number, lineEnd: number, prefix: string): string | null {
  const lines: string[] = [];
  for (let line = lineStart + 1; line < lineEnd; line++) {
    const text = unquote(editor.getLine(line), prefix);
    if (text === null) {
      return null;
    }
    lines.push(text);
  }
  return lines.join('\n');
}

type BlockSpan = { lineStart: number; lineEnd: number; prefix: string };

// Finds the fenced block that was rendered. Obsidian gives a section for a block in
// the note body, but none for a block inside a callout (getSectionInfo returns null).
// Then the note's lines are searched for ```sfl fences whose body is the rendered
// source, and the search only succeeds when exactly one such block exists.
function locateBlock(
  ctx: MarkdownPostProcessorContext,
  container: HTMLElement,
  editor: Editor,
  source: string,
): BlockSpan | 'missing' | 'ambiguous' {
  const info = ctx.getSectionInfo(container);
  if (info) {
    // A stale section can point past the end of the note; the caller reports that case.
    const inRange = info.lineEnd < editor.lineCount();
    return {
      lineStart: info.lineStart,
      lineEnd: info.lineEnd,
      prefix: inRange ? quotePrefix(editor.getLine(info.lineStart)) : '',
    };
  }
  const wanted = source.replace(/\s+$/, '');
  const found: BlockSpan[] = [];
  for (let lineStart = 0; lineStart < editor.lineCount(); lineStart++) {
    const prefix = quotePrefix(editor.getLine(lineStart));
    const open = unquote(editor.getLine(lineStart), prefix);
    if (open === null || !OPEN_FENCE.test(open)) {
      continue;
    }
    let lineEnd = lineStart + 1;
    while (lineEnd < editor.lineCount()) {
      const text = unquote(editor.getLine(lineEnd), prefix);
      if (text === null) {
        break;
      }
      if (CLOSE_FENCE.test(text)) {
        break;
      }
      lineEnd++;
    }
    if (lineEnd >= editor.lineCount() || !CLOSE_FENCE.test(unquote(editor.getLine(lineEnd), prefix) ?? '')) {
      continue;
    }
    const body = bodyLines(editor, lineStart, lineEnd, prefix);
    if (body !== null && body.replace(/\s+$/, '') === wanted) {
      found.push({ lineStart, lineEnd, prefix });
    }
  }
  if (found.length === 0) {
    return 'missing';
  }
  return found.length === 1 ? found[0] : 'ambiguous';
}

// --- reveal an owner id's source lines in the Code view textarea -------------
import { ownerLineRange } from '../sfl/ownerLines';

export function revealOwnerInTextarea(textarea: HTMLTextAreaElement, text: string, id: string): void {
  const lines = text.split('\n');
  const range = ownerLineRange(lines, id);
  if (!range) {
    return;
  }
  let startCh = 0;
  for (let i = 0; i < range.start; i++) startCh += lines[i].length + 1;
  let endCh = startCh;
  for (let i = range.start; i <= range.end; i++) endCh += lines[i].length + 1;
  try {
    textarea.setSelectionRange(startCh, Math.max(startCh, endCh - 1));
  } catch {
    return;
  }
  const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 18;
  textarea.scrollTop = Math.max(0, (range.start - 1) * lineHeight);
}

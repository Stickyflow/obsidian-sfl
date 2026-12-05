import { OWNER_KIND_PATTERN } from './ownerKinds';

// --- owner id → source lines (Code view "jump to this shape") -----------------
// A small brace-depth scan, ported from vscode-sfl-preview/src/sflOwnerBlocks.ts.
// Approximate on purpose — a reveal location, not a document mutation — so it
// doesn't need the real lexer (a `{` inside a `"""` string can throw depth off).
const OWNER_HEADER = new RegExp(`^\\s*(${OWNER_KIND_PATTERN})\\s+([A-Za-z_][\\w]*)\\b`);

export function stripStringsAndComments(line: string): string {
  return line.replace(/\/\/.*$/, '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

export function ownerLineRange(lines: string[], id: string): { start: number; end: number } | null {
  const bare = id.includes('.') ? (id.split('.').pop() ?? id) : id;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(OWNER_HEADER);
    if (!match || (match[2] !== id && match[2] !== bare)) {
      continue;
    }
    let depth = 0;
    for (let j = i; j < lines.length; j++) {
      for (const ch of stripStringsAndComments(lines[j])) {
        if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) return { start: i, end: j };
      }
    }
    return { start: i, end: lines.length - 1 };
  }
  return null;
}

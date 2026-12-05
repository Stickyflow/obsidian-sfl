// The "Insert SFL diagram" editor command: drops a small starter diagram into
// the note as a fenced ```sfl block. planInsert() is the pure text logic (which
// range to replace, where the blank separator lines go, where the cursor lands)
// and does not touch Obsidian; insertDiagram() reads the editor and applies the
// plan as one replaceRange, so it is one undo step.
import type { Editor, EditorPosition } from 'obsidian';

// A minimal scaffold, not a showcase: three shapes in a row, two arrows, one
// named Style shared by the shapes. Colours are explicit so it reads the same
// on light and dark themes.
const STARTER: string[] = [
  'sfl 1.12',
  '',
  'Style Box {',
  '  shape: rounded_rectangle',
  '  cornerRadius: 10',
  '  fill: "#4f46e5"',
  '  stroke: "#312e81"',
  '  strokeWidth: 2',
  '  textColor: "#ffffff"',
  '}',
  '',
  'Model Flow {',
  '  Shape start : Box {',
  '    text: "Start"',
  '    layout { position: 0, 0; size: 140, 64 }',
  '  }',
  '  Shape step : Box {',
  '    text: "Step"',
  '    layout { position: 220, 0; size: 140, 64 }',
  '  }',
  '  Shape done : Box {',
  '    text: "Done"',
  '    layout { position: 440, 0; size: 140, 64 }',
  '  }',
  '  Link link1 {',
  '    from: start, right (0.5)',
  '    to: step, left (0.5)',
  '    style { markerEnd: arrow; stroke: "#64748b"; strokeWidth: 2 }',
  '  }',
  '  Link link2 {',
  '    from: step, right (0.5)',
  '    to: done, left (0.5)',
  '    style { markerEnd: arrow; stroke: "#64748b"; strokeWidth: 2 }',
  '  }',
  '}',
];

export interface InsertPlan {
  from: EditorPosition;
  to: EditorPosition;
  text: string;
  cursor: EditorPosition;
}

const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === '';

// Plans the insert for a note given as its lines and the cursor's line index.
// On a blank cursor line the block replaces that line; otherwise it goes on the
// line after the cursor, without splitting the cursor line's text. Blank
// separators are added only where non-empty text would touch the block, and
// the cursor always ends on an empty line right below the closing fence.
export function planInsert(lines: string[], cursorLine: number): InsertPlan {
  const fence = ['```sfl', ...STARTER, '```'];
  const current = lines[cursorLine] ?? '';

  if (isBlank(current)) {
    const above = isBlank(lines[cursorLine - 1]) ? [] : [''];
    // The existing blank line below the block doubles as the cursor line.
    const below = isBlank(lines[cursorLine + 1]) && lines.length > cursorLine + 1 ? [] : [''];
    const block = [...above, ...fence, ...below];
    return {
      from: { line: cursorLine, ch: 0 },
      to: { line: cursorLine, ch: current.length },
      text: block.join('\n'),
      cursor: { line: cursorLine + above.length + fence.length, ch: 0 },
    };
  }

  // Non-empty cursor line: the block always needs a blank line above it.
  const below = isBlank(lines[cursorLine + 1]) && lines.length > cursorLine + 1 ? [] : [''];
  const end = { line: cursorLine, ch: current.length };
  return {
    from: end,
    to: end,
    text: `\n${['', ...fence, ...below].join('\n')}`,
    // The blank line above the block, then the block: the cursor lands after the fence.
    cursor: { line: cursorLine + 2 + fence.length, ch: 0 },
  };
}

// Inserts the starter diagram at the cursor and moves the cursor below it.
export function insertDiagram(editor: Editor): void {
  const cursor = editor.getCursor();
  const plan = planInsert(editor.getValue().split('\n'), cursor.line);
  editor.replaceRange(plan.text, plan.from, plan.to);
  editor.setCursor(plan.cursor);
}

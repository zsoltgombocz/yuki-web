import { structuredPatch } from 'diff';

/** One line of a unified diff. */
export interface DiffLine {
  kind: 'context' | 'add' | 'remove' | 'note';
  text: string;
  /** Line number in the old file (context and removed lines). */
  oldNo: number | null;
  /** Line number in the new file (context and added lines). */
  newNo: number | null;
}

/** A hunk: a run of changed lines with a little context. */
export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

/** A file's diff summary. */
export interface FileDiff {
  hunks: DiffHunk[];
  added: number;
  removed: number;
}

/**
 * The unified diff of two texts, line by line, with `context` unchanged lines around each change.
 * The output is data for rendering as text; nothing in it is ever interpreted as markup.
 */
export function unifiedDiff(before: string, after: string, context = 3): FileDiff {
  const patch = structuredPatch('before', 'after', before, after, undefined, undefined, {
    context,
  });
  let added = 0;
  let removed = 0;
  const hunks = patch.hunks.map((h): DiffHunk => {
    let oldNo = h.oldStart;
    let newNo = h.newStart;
    const lines = h.lines.map((raw): DiffLine => {
      const mark = raw.charAt(0);
      const text = raw.slice(1);
      if (mark === '+') {
        added++;
        return { kind: 'add', text, oldNo: null, newNo: newNo++ };
      }
      if (mark === '-') {
        removed++;
        return { kind: 'remove', text, oldNo: oldNo++, newNo: null };
      }
      if (mark === '\\') return { kind: 'note', text: text.trim(), oldNo: null, newNo: null };
      return { kind: 'context', text, oldNo: oldNo++, newNo: newNo++ };
    });
    return {
      header: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`,
      lines,
    };
  });
  return { hunks, added, removed };
}

/** One row of a side-by-side diff: the old line on the left, the new one on the right. */
export interface SideRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

/**
 * A hunk's lines as side-by-side rows: unchanged lines on both sides, a run of removed lines
 * paired with the run of added lines that follows it (the longer run leaves blanks on the other
 * side), and notes across.
 */
export function sideBySide(lines: readonly DiffLine[]): SideRow[] {
  const rows: SideRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l === undefined) break;
    if (l.kind === 'context' || l.kind === 'note') {
      rows.push({ left: l, right: l });
      i++;
      continue;
    }
    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];
    for (let r = lines[i]; r?.kind === 'remove'; r = lines[++i]) removed.push(r);
    for (let a = lines[i]; a?.kind === 'add'; a = lines[++i]) added.push(a);
    const n = Math.max(removed.length, added.length);
    for (let k = 0; k < n; k++) rows.push({ left: removed[k] ?? null, right: added[k] ?? null });
  }
  return rows;
}

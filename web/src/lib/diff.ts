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

import { describe, expect, it } from 'vitest';
import { rollbackChanges } from '../src/components/persona-history';
import { unifiedDiff } from '../src/lib/diff';
import { draftChanges, fileNameProblem, formatBytes, type LivePersona } from '../src/lib/persona';
import { isDraftDirty, personaDraft } from '../src/lib/persona-draft';

const file = (name: string, content: string) => ({
  name,
  content,
  sha256: 'x'.repeat(64),
  bytes: content.length,
});

describe('unifiedDiff', () => {
  it('numbers lines and counts additions and removals', () => {
    const d = unifiedDiff('a\nb\nc\n', 'a\nB\nc\nd\n');
    expect(d.added).toBe(2);
    expect(d.removed).toBe(1);
    expect(d.hunks).toHaveLength(1);
    expect(d.hunks[0]?.lines).toEqual([
      { kind: 'context', text: 'a', oldNo: 1, newNo: 1 },
      { kind: 'remove', text: 'b', oldNo: 2, newNo: null },
      { kind: 'add', text: 'B', oldNo: null, newNo: 2 },
      { kind: 'context', text: 'c', oldNo: 3, newNo: 3 },
      { kind: 'add', text: 'd', oldNo: null, newNo: 4 },
    ]);
  });

  it('has no hunks for identical text and one for a new file', () => {
    expect(unifiedDiff('same', 'same').hunks).toEqual([]);
    const created = unifiedDiff('', 'x\ny\n');
    expect(created.added).toBe(2);
    expect(created.removed).toBe(0);
  });

  it('marks a missing final newline', () => {
    const d = unifiedDiff('a\n', 'a');
    expect(d.hunks[0]?.lines.some((l) => l.kind === 'note')).toBe(true);
  });
});

describe('file names', () => {
  it.each(['notes.md', 'rules.yaml', 'a.yml', 'Bio_2-x.v1.md'])('accepts %s', (n) => {
    expect(fileNameProblem(n, [])).toBeNull();
  });
  it.each(['', '../x.md', 'sub/x.md', '.x.md', 'x.txt', 'x.md ', '-x.md'])('refuses %j', (n) => {
    expect(fileNameProblem(n, [])).not.toBeNull();
  });
  it('refuses an existing name', () => {
    expect(fileNameProblem('a.md', ['a.md'])).toMatch(/already exists/);
  });
  it('formats sizes', () => {
    expect(formatBytes(10)).toBe('10 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
  });
});

describe('draft', () => {
  const live: LivePersona = {
    files: [file('a.md', 'A'), file('b.md', 'B')],
    base: { 'a.md': '1'.repeat(64), 'b.md': '2'.repeat(64) },
    skipped: [],
  };

  it('lists new and changed files, not untouched or reverted ones', () => {
    expect(draftChanges(live.files, { 'a.md': 'A', 'b.md': 'B2', 'c.md': '' })).toEqual([
      { name: 'b.md', before: 'B', after: 'B2' },
      { name: 'c.md', before: null, after: '' },
    ]);
  });

  it('is dirty only with real changes, and keeps edits when rebased', () => {
    personaDraft.clear();
    personaDraft.setStartedFrom(live);
    expect(isDraftDirty()).toBe(false);
    personaDraft.setFile('a.md', 'A');
    expect(isDraftDirty()).toBe(false);
    personaDraft.setFile('a.md', 'A2');
    expect(isDraftDirty()).toBe(true);
    personaDraft.setStartedFrom({ ...live, files: [file('a.md', 'A2'), file('b.md', 'B')] });
    expect(personaDraft.get().files).toEqual({ 'a.md': 'A2' });
    expect(isDraftDirty()).toBe(false);
    personaDraft.setFile('n.md', 'new');
    personaDraft.revertFile('n.md');
    expect(isDraftDirty()).toBe(false);
    personaDraft.clear();
    expect(personaDraft.get()).toEqual({ startedFrom: null, files: {} });
  });
});

describe('rollbackChanges', () => {
  it('restores the version exactly: changed, added back and removed files', () => {
    expect(
      rollbackChanges(
        [file('a.md', 'A'), file('b.md', 'B'), file('new.md', 'N')],
        [file('a.md', 'A0'), file('b.md', 'B'), file('old.md', 'O')],
      ),
    ).toEqual([
      { name: 'a.md', before: 'A', after: 'A0' },
      { name: 'new.md', before: 'N', after: null },
      { name: 'old.md', before: null, after: 'O' },
    ]);
  });
});

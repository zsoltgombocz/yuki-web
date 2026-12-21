import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PersonaFilesEditor } from '../src/components/persona-files-editor';
import { rollbackChanges } from '../src/components/persona-history';
import { sideBySide, unifiedDiff } from '../src/lib/diff';
import {
  applyStage,
  draftChanges,
  fileNameProblem,
  formatBytes,
  newPersonaFileContent,
  personaFileHint,
  type LivePersona,
} from '../src/lib/persona';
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
  it.each(['notes.md', 'rules.yaml', 'formats.yaml', 'a.yml', 'Bio_2-x.v1.md'])(
    'accepts %s',
    (n) => {
      expect(fileNameProblem(n, [])).toBeNull();
    },
  );
  it.each(['', '../x.md', 'sub/x.md', '.x.md', 'x.txt', 'x.md ', '-x.md'])('refuses %j', (n) => {
    expect(fileNameProblem(n, [])).not.toBeNull();
  });
  it('refuses an existing name', () => {
    expect(fileNameProblem('a.md', ['a.md'])).toMatch(/already exists/);
  });
  it('accepts blocklist.yaml as a top-level persona file', () => {
    expect(fileNameProblem('blocklist.yaml', ['character.md', 'formats.yaml'])).toBeNull();
  });
});

describe('persona file hints and templates', () => {
  it('explains blocklist.yaml and formats.yaml, and nothing for other files', () => {
    expect(personaFileHint('blocklist.yaml')).toMatch(/category: \[terms\]/);
    expect(personaFileHint('blocklist.yaml')).toMatch(/word\* matches the start of a word/);
    expect(personaFileHint('formats.yaml')).toMatch(/Video formats/);
    expect(personaFileHint('character.md')).toBeNull();
  });

  it('starts a new blocklist.yaml from a neutral example and other files empty', () => {
    expect(newPersonaFileContent('blocklist.yaml')).toBe(
      '# category: [terms]; word* matches word starts\nslur: []\nprofanity: []\n',
    );
    expect(newPersonaFileContent('notes.md')).toBe('');
  });

  it('shows the hint above the editor of a known file', () => {
    const files: Record<string, string> = {
      'blocklist.yaml': 'slur: []\n',
      'character.md': '# Yuki\n',
    };
    const render = (current: string): string =>
      renderToStaticMarkup(
        <PersonaFilesEditor
          names={Object.keys(files)}
          current={current}
          onSelect={() => undefined}
          liveContent={(n) => files[n] ?? null}
          contentOf={(n) => files[n] ?? ''}
          isChanged={() => false}
          isEdited={() => false}
          onChange={() => undefined}
          onRevert={() => undefined}
          onAdd={() => undefined}
        />,
      );
    expect(render('blocklist.yaml')).toContain('Words that never go out');
    expect(render('character.md')).not.toContain('Words that never go out');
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

describe('side-by-side diff rows', () => {
  it('pairs removed lines with the added lines after them, blanks for the rest', () => {
    const d = unifiedDiff('a\nb\nc\nd\n', 'a\nB\nC\nX\nd\n');
    const rows = sideBySide(d.hunks[0]?.lines ?? []);
    expect(rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null])).toEqual([
      ['a', 'a'],
      ['b', 'B'],
      ['c', 'C'],
      [null, 'X'],
      ['d', 'd'],
    ]);
    expect(rows[1]?.left?.oldNo).toBe(2);
    expect(rows[3]?.right?.newNo).toBe(4);
  });

  it('shows a removed run without additions on the left only', () => {
    const rows = sideBySide(unifiedDiff('a\nb\n', 'a\n').hunks[0]?.lines ?? []);
    expect(rows.at(-1)).toMatchObject({ left: { kind: 'remove', text: 'b' }, right: null });
  });
});

describe('apply steps', () => {
  const base = {
    changes: 2,
    reviewing: false,
    dialogOpen: false,
    request: undefined,
    filed: false,
  };
  it('goes edit → review → confirm code → applied', () => {
    expect(applyStage({ ...base, changes: 0 })).toBe(0);
    expect(applyStage(base)).toBe(0);
    expect(applyStage({ ...base, reviewing: true })).toBe(1);
    expect(applyStage({ ...base, reviewing: true, dialogOpen: true })).toBe(2);
    expect(applyStage({ ...base, reviewing: true, filed: true })).toBe(2);
    expect(applyStage({ ...base, filed: true, request: { status: 'pending' } })).toBe(2);
    expect(applyStage({ ...base, changes: 0, filed: true, request: { status: 'applied' } })).toBe(
      3,
    );
  });

  it('goes back to the review after a refusal', () => {
    expect(
      applyStage({ ...base, reviewing: true, filed: true, request: { status: 'refused' } }),
    ).toBe(1);
  });
});

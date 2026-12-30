import { useId, useState, type SyntheticEvent } from 'react';
import {
  fileNameProblem,
  formatBytes,
  newPersonaFileContent,
  PERSONA_MAX_FILE_BYTES,
  personaFileHint,
  utf8Bytes,
} from '../lib/persona';
import { Segmented } from './kit/controls';
import { Markdown } from './markdown';
import { Badge } from './ui';

/**
 * The persona file list with a plain text editor and a "new file" form. It holds no draft of
 * its own: the persona page keeps its draft in memory across pages, the voicelab keeps copies
 * for one run only, and both pass their contents and changes in.
 */
export function PersonaFilesEditor({
  names,
  current,
  onSelect,
  liveContent,
  contentOf,
  isChanged,
  isEdited,
  onChange,
  onRevert,
  onAdd,
  label = 'Persona files',
  editorClassName = 'min-h-[60vh]',
}: {
  /** Every file name, sorted. */
  names: readonly string[];
  /** The file in the editor, or null when there is none. */
  current: string | null;
  onSelect: (name: string) => void;
  /** The live content, or null for a new file. */
  liveContent: (name: string) => string | null;
  /** The content as edited. */
  contentOf: (name: string) => string;
  /** Whether the file differs from the live one. */
  isChanged: (name: string) => boolean;
  /** Whether the file has edits that can be reverted. */
  isEdited: (name: string) => boolean;
  onChange: (name: string, content: string) => void;
  onRevert: (name: string) => void;
  /**
   * Adds a file (the name is already checked) with its starting content: a template for a file
   * with a known role such as `blocklist.yaml`, else empty.
   */
  onAdd: (name: string, content: string) => void;
  /** The accessible name of the file list. */
  label?: string;
  editorClassName?: string;
}) {
  const [newName, setNewName] = useState('');
  const [newNameError, setNewNameError] = useState<string | null>(null);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const editorId = useId();
  const newNameId = useId();

  const addFile = (e: SyntheticEvent): void => {
    e.preventDefault();
    const name = newName.trim();
    const problem = fileNameProblem(name, names);
    setNewNameError(problem);
    if (problem !== null) return;
    onAdd(name, newPersonaFileContent(name));
    setNewName('');
  };

  return (
    <div className="y-card grid lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="flex flex-col gap-3 border-line p-4 max-lg:border-b lg:border-r">
        <h2 className="y-h2">
          Files <span className="y-h2-n">{names.length}</span>
        </h2>
        <nav aria-label={label}>
          <ul className="flex flex-col gap-0.5">
            {names.map((name) => {
              const isNew = liveContent(name) === null;
              const changed = isChanged(name);
              return (
                <li key={name}>
                  <button
                    type="button"
                    aria-current={name === current ? 'true' : undefined}
                    onClick={() => {
                      onSelect(name);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] ${
                      name === current
                        ? 'bg-selected text-fg'
                        : 'text-muted hover:bg-hover hover:text-fg'
                    }`}
                  >
                    <span className="truncate">{name}</span>
                    <span className="ml-auto shrink-0 text-[12px]">
                      {utf8Bytes(contentOf(name)) > PERSONA_MAX_FILE_BYTES ? (
                        <span className="text-bad-fg">too large</span>
                      ) : isNew ? (
                        <Badge tone="good">new</Badge>
                      ) : changed ? (
                        <span className="text-warn-fg">edited</span>
                      ) : (
                        <span className="text-subtle">
                          {formatBytes(utf8Bytes(contentOf(name)))}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <form onSubmit={addFile} className="flex flex-col gap-1" noValidate>
          <label htmlFor={newNameId} className="text-[13px] font-medium">
            New file
          </label>
          <div className="flex gap-2">
            <input
              id={newNameId}
              type="text"
              placeholder="notes.md"
              value={newName}
              aria-invalid={newNameError !== null}
              aria-describedby={newNameError !== null ? `${newNameId}-error` : undefined}
              onChange={(e) => {
                setNewName(e.target.value);
                setNewNameError(null);
              }}
              className="y-control min-w-0 flex-1 px-2.5 font-mono text-[12.5px]"
            />
            <button type="submit" className="y-btn">
              Add
            </button>
          </div>
          {newNameError !== null && (
            <p id={`${newNameId}-error`} className="y-err text-[12px]">
              {newNameError}
            </p>
          )}
        </form>
      </div>
      {current === null ? (
        <div className="y-empty">
          <p className="y-t">No files yet</p>
          <p className="y-m">Add the first file on the left.</p>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <label htmlFor={editorId} className="y-t">
              {current}
            </label>
            <span
              className={`text-[12px] ${utf8Bytes(contentOf(current)) > PERSONA_MAX_FILE_BYTES ? 'text-bad-fg' : 'text-subtle'}`}
            >
              {formatBytes(utf8Bytes(contentOf(current)))} of {formatBytes(PERSONA_MAX_FILE_BYTES)}
            </span>
            {isEdited(current) && (
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                onClick={() => {
                  onRevert(current);
                }}
              >
                {liveContent(current) === null ? 'Remove new file' : 'Revert file'}
              </button>
            )}
            {current.endsWith('.md') && (
              <span className="ml-auto">
                <Segmented<'edit' | 'preview'>
                  label={`View of ${current}`}
                  value={view}
                  options={[
                    { value: 'edit', label: 'Edit' },
                    { value: 'preview', label: 'Preview' },
                  ]}
                  onChange={setView}
                />
              </span>
            )}
          </div>
          {personaFileHint(current) !== null && (
            <p className="y-m border-b border-line px-4 py-2.5">{personaFileHint(current)}</p>
          )}
          {view === 'preview' && current.endsWith('.md') ? (
            <div
              className={`${editorClassName} w-full overflow-y-auto px-4 py-3 text-[13.5px] leading-relaxed`}
              aria-label={`Preview of ${current}`}
            >
              <Markdown source={contentOf(current)} />
            </div>
          ) : (
            <textarea
              id={editorId}
              value={contentOf(current)}
              spellCheck={false}
              onChange={(e) => {
                onChange(current, e.target.value);
              }}
              className={`${editorClassName} block w-full resize-y rounded-none rounded-b-xl border-0 bg-transparent px-4 py-3 font-mono text-[13px] leading-[1.75] focus:ring-0`}
            />
          )}
        </div>
      )}
    </div>
  );
}

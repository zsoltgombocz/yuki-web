import { useState } from 'react';
import {
  cronPreview,
  differsFromDefault,
  draftValue,
  entriesAt,
  entryDefaults,
  envOf,
  envUnder,
  filterFields,
  groupSections,
  inputText,
  isFieldChanged,
  isListDraft,
  listDraftOf,
  listText,
  objectListChanges,
  orderedItems,
  parseFieldInput,
  ruleProblems,
  valueAt,
  type ConfigDraft,
  type ConfigField,
  type ConfigView,
  type DraftEntry,
  type DraftValue,
  type FieldFilter,
  type ItemDraft,
  type ListDraft,
  type RuleProblem,
} from '../lib/settings';
import { IconChevron, IconLock, IconPlus } from './icons';
import { SearchBox, Segmented, Select } from './kit/controls';
import { Badge, EmptyState } from './ui';

const FILTERS = [
  { value: 'all', label: 'All keys' },
  { value: 'changed', label: 'Edited' },
  { value: 'non_default', label: 'Not default' },
] as const;

/** The text of a schema default. */
function defaultText(value: unknown): string {
  if (value === null) return 'none';
  if (typeof value === 'string') return value === '' ? '""' : value;
  return JSON.stringify(value);
}

/** The bounds of a number key, e.g. `0 – 1` or `more than 0`. */
/**
 * Password managers ignore `autocomplete="off"` and fill numbers into config fields (an
 * authenticator code once landed in four timeouts behind the step-up dialog). Each manager's own
 * "leave this field alone" attribute keeps them out.
 */
const NO_AUTOFILL = {
  'data-protonpass-ignore': 'true',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const;

export function boundsText(f: Pick<ConfigField, 'min' | 'max' | 'minExclusive' | 'maxExclusive'>) {
  const lo =
    f.min === undefined ? null : `${f.minExclusive === true ? 'more than' : 'at least'} ${f.min}`;
  const hi =
    f.max === undefined ? null : `${f.maxExclusive === true ? 'less than' : 'at most'} ${f.max}`;
  if (lo !== null && hi !== null && f.minExclusive !== true && f.maxExclusive !== true)
    return `${String(f.min)} – ${String(f.max)}`;
  return [lo, hi].filter((x) => x !== null).join(', ');
}

/** How many lines a list key may have, e.g. `1 – 20 lines`, and how long each may be. */
export function listBoundsText(f: Pick<ConfigField, 'minItems' | 'maxItems' | 'item'>): string {
  const count = boundsText({
    ...(f.minItems !== undefined && f.minItems > 0 ? { min: f.minItems } : {}),
    ...(f.maxItems !== undefined ? { max: f.maxItems } : {}),
  });
  const len = f.item?.maxLength;
  return [
    'one per line',
    count !== '' ? `${count} lines` : '',
    len !== undefined ? `each at most ${String(len)} characters` : '',
  ]
    .filter((x) => x !== '')
    .join(' · ');
}

/** The environment variable of a `*_env` key: its name and whether the daemon has it set. */
function EnvBadge({ env }: { env: ConfigView['env'][number] }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <code className="font-mono text-xs">{env.name}</code>
      <Badge tone={env.set ? 'good' : 'bad'}>{env.set ? 'set' : 'missing'}</Badge>
    </span>
  );
}

/** The control of one key. Values are shown as text; nothing is interpreted as markup. */
function FieldControl({
  field,
  id,
  current,
  input,
  onChange,
  disabled,
}: {
  field: ConfigField;
  id: string;
  current: unknown;
  input: DraftValue | undefined;
  onChange: (v: DraftValue) => void;
  disabled: boolean;
}) {
  if (field.kind === 'boolean') {
    const checked =
      typeof input === 'boolean'
        ? input
        : typeof current === 'boolean'
          ? current
          : field.defaultValue === true;
    return (
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="y-switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
    );
  }
  if (field.kind === 'list') {
    const lines = typeof input === 'string' ? input : listText(current);
    return (
      <textarea
        id={id}
        value={lines}
        rows={Math.min(8, Math.max(2, lines.split('\n').length + 1))}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        {...NO_AUTOFILL}
        placeholder="one per line"
        onChange={(e) => {
          onChange(e.target.value);
        }}
        className="w-full resize-y font-mono text-[12.5px]"
      />
    );
  }
  const text = typeof input === 'string' ? input : inputText(current);
  if (field.kind === 'enum') {
    const options = [
      ...(field.nullable || field.optional || text === ''
        ? [{ value: '', label: '(not set)' }]
        : []),
      ...(field.options ?? []).map((o) => ({ value: o, label: o })),
    ];
    if (disabled)
      return <input id={id} type="text" value={text} disabled className="y-control w-full px-3" />;
    return (
      <Select
        label={field.key}
        value={text}
        options={options}
        onChange={(v) => {
          onChange(v);
        }}
      />
    );
  }
  const numeric = field.kind === 'integer' || field.kind === 'number';
  return (
    <input
      id={id}
      type={numeric ? 'number' : 'text'}
      inputMode={numeric ? (field.kind === 'integer' ? 'numeric' : 'decimal') : undefined}
      step={numeric ? (field.kind === 'integer' ? 1 : 'any') : undefined}
      min={
        numeric && field.min !== undefined && field.minExclusive !== true ? field.min : undefined
      }
      max={
        numeric && field.max !== undefined && field.maxExclusive !== true ? field.max : undefined
      }
      value={text}
      disabled={disabled}
      spellCheck={false}
      autoComplete="off"
      {...NO_AUTOFILL}
      placeholder={field.nullable || field.optional ? 'not set' : undefined}
      onChange={(e) => {
        onChange(e.target.value);
      }}
      className={`y-control w-full px-3 ${numeric ? 'tabular-nums' : 'font-mono text-[12.5px]'}`}
    />
  );
}

/** One key of the form: name, meaning, default, control, and what is special about it. */
export function FieldRow({
  field,
  view,
  config,
  draft,
  onChange,
  onRevert,
  locked,
  rules = [],
  idPrefix = '',
  inEntry = false,
}: {
  field: ConfigField;
  view: Pick<ConfigView, 'env'>;
  config: Readonly<Record<string, unknown>> | null;
  draft: ConfigDraft;
  onChange: (key: string, v: DraftEntry) => void;
  onRevert: (key: string) => void;
  /** The whole form is locked (a request is on its way). */
  locked: boolean;
  /** Broken rules across keys (shown on the entries of a list they are about). */
  rules?: readonly RuleProblem[];
  /** Makes the input's id unique when the same key is shown for several list entries. */
  idPrefix?: string;
  /** The key belongs to a list entry: its path is relative to the entry and shown whole. */
  inEntry?: boolean;
}) {
  const id = `cfg-${idPrefix}${field.key}`;
  const descId = `${id}-desc`;
  const current = valueAt(config, field.path);
  const entry = draft[field.key];
  const input = draftValue(entry);
  const changed = isFieldChanged(field, draft, config);
  const parsed = input === undefined ? null : parseFieldInput(field, input);
  const problem = parsed !== null && !parsed.ok ? parsed.problem : null;
  const parent = field.path.slice(inEntry ? 0 : 1, -1).join('.');
  const env = field.envKey ? envOf(view, field.key) : null;
  const nested = field.kind === 'json' ? envUnder(view, field.key) : [];
  const cron =
    field.name === 'cron' && field.kind === 'string'
      ? cronPreview(typeof input === 'string' ? input : inputText(current))
      : null;
  const bounds =
    field.kind === 'integer' || field.kind === 'number'
      ? boundsText(field)
      : field.kind === 'list'
        ? listBoundsText(field)
        : '';
  return (
    <div
      className={`grid gap-x-6 gap-y-2 border-l-2 py-3 pr-1 pl-3 ${
        field.kind === 'objects' ? '' : 'md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]'
      } ${changed ? 'border-brand bg-brand/5' : 'border-transparent'}`}
      data-changed={changed ? 'true' : undefined}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="font-mono text-[12.5px] font-semibold break-all">
            {parent !== '' && <span className="font-normal text-muted">{parent}.</span>}
            {field.name}
          </label>
          {changed && <Badge tone="info">edited</Badge>}
          {!changed && differsFromDefault(field, config) && (
            <Badge tone="neutral" title="The file sets another value than the default">
              not default
            </Badge>
          )}
          {field.readOnly && (
            <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
              <IconLock className="size-3" /> change on the server
            </span>
          )}
        </div>
        {field.description !== undefined && (
          <p id={descId} className="mt-0.5 text-[12.5px] text-muted">
            {field.description}
          </p>
        )}
        <p className="mt-0.5 text-[11.5px] text-subtle">
          {field.hasDefault ? `default: ${defaultText(field.defaultValue)}` : 'no default'}
          {bounds !== '' ? ` · ${bounds}` : ''}
          {field.kind === 'enum' && field.options !== undefined
            ? ` · ${field.options.join(' | ')}`
            : ''}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        {field.kind === 'objects' ? (
          <ObjectListEditor
            field={field}
            view={view}
            config={config}
            entry={isListDraft(entry) ? entry : undefined}
            rules={rules}
            locked={locked}
            onChange={(d) => {
              onChange(field.key, d);
            }}
          />
        ) : field.kind === 'json' ? (
          <>
            <pre
              id={id}
              className="max-h-40 overflow-auto rounded-lg border border-line bg-sunken px-2.5 py-2 font-mono text-[11.5px] break-all whitespace-pre-wrap"
            >
              {current === undefined ? '(not set)' : JSON.stringify(current)}
            </pre>
            <p className="text-[11.5px] text-muted">Edit these in the YAML tab.</p>
            {nested.map((e) => (
              <span key={e.key} className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                <span className="font-mono text-muted">{e.key.slice(field.key.length)}</span>
                <EnvBadge env={e} />
              </span>
            ))}
          </>
        ) : field.envKey && field.readOnly ? (
          env !== null ? (
            <EnvBadge env={env} />
          ) : (
            <span className="text-[12.5px] text-muted">
              {typeof current === 'string' && current !== '' ? (
                <code className="font-mono text-xs">{current}</code>
              ) : (
                'not set'
              )}
            </span>
          )
        ) : (
          <FieldControl
            field={field}
            id={id}
            current={current}
            input={input}
            disabled={field.readOnly || locked}
            onChange={(v) => {
              onChange(field.key, v);
            }}
          />
        )}
        {cron !== null && <p className="text-[11.5px] text-muted">{cron}</p>}
        {problem !== null && (
          <p className="text-[11.5px] text-bad-fg" role="alert">
            {problem}
          </p>
        )}
        {entry !== undefined && (
          <button
            type="button"
            className="y-link self-start text-[11.5px]"
            onClick={() => {
              onRevert(field.key);
            }}
          >
            {field.kind === 'objects' ? 'Undo every edit of this list' : 'Undo edit'}
          </button>
        )}
      </div>
    </div>
  );
}

/** The singular of a list key's name for its buttons (`channels` → `channel`). */
const singular = (name: string): string => (name.endsWith('s') ? name.slice(0, -1) : name);

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** The heading of a list entry: its name (or `#n`) and its id, as typed or as loaded. */
export function entryHeading(
  item: ItemDraft,
  origin: Readonly<Record<string, unknown>>,
  pos: number,
): { title: string; id: string | null } {
  const text = (key: string): string | null => {
    const typed = item.values[key];
    const v = typeof typed === 'string' ? typed : origin[key];
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
  };
  return { title: text('name') ?? `#${String(pos + 1)}`, id: text('id') };
}

/**
 * The editor of a list of entries with fixed keys (`discord.channels`): each entry as a
 * collapsible card with its keys as form rows, Remove on each, Restore on a removed one and Add
 * for a new one (which starts from the defaults). Every key is checked like any other; the rules
 * across keys are shown on the entry they are about.
 */
function ObjectListEditor({
  field,
  view,
  config,
  entry,
  rules,
  locked,
  onChange,
}: {
  field: ConfigField;
  view: Pick<ConfigView, 'env'>;
  config: Readonly<Record<string, unknown>> | null;
  entry: ListDraft | undefined;
  rules: readonly RuleProblem[];
  locked: boolean;
  onChange: (d: ListDraft) => void;
}) {
  const entries = entriesAt(config, field.path);
  const draft = entry ?? listDraftOf(field, config);
  const items = orderedItems(draft);
  const kept = new Set(items.map((i) => i.origin));
  const removed = entries.map((_, i) => i).filter((i) => !kept.has(i));
  const defaults = entryDefaults(field);
  const fields = field.itemFields ?? [];
  const word = singular(field.name);
  const atMax = field.maxItems !== undefined && items.length >= field.maxItems;
  const listProblems = entry !== undefined ? objectListChanges(field, entry, config).problems : [];
  const update = (pos: number, next: ItemDraft | null): void => {
    onChange({
      items: items.flatMap((it, i) => (i !== pos ? [it] : next === null ? [] : [next])),
    });
  };
  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 && removed.length === 0 && (
        <p className="text-[12.5px] text-muted">No {field.name} yet.</p>
      )}
      {items.map((item, pos) => {
        const base = item.origin === null ? defaults : asRecord(entries[item.origin]);
        const mine = rules.filter((r) => r.key.startsWith(`${field.key}[`) && r.index === pos);
        const edited = fields.some((f) => isFieldChanged(f, item.values, base));
        const head = entryHeading(item, base, pos);
        return (
          <details
            key={item.origin !== null ? `entry-${String(item.origin)}` : `new-${String(pos)}`}
            open={item.origin === null || mine.length > 0}
            className="group/entry rounded-lg border border-line"
            data-entry={pos}
          >
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 select-none [&::-webkit-details-marker]:hidden">
              <IconChevron className="size-3 text-muted transition-transform group-open/entry:rotate-90" />
              <span className="font-medium">{head.title}</span>
              {head.id !== null && (
                <code className="font-mono text-[11.5px] text-muted">{head.id}</code>
              )}
              {item.origin === null ? (
                <Badge tone="info">new</Badge>
              ) : (
                edited && <Badge tone="info">edited</Badge>
              )}
              {mine.length > 0 && <Badge tone="bad">{mine.length} to fix</Badge>}
              <button
                type="button"
                className="y-btn ml-auto"
                data-size="sm"
                data-variant="ghost"
                disabled={locked}
                onClick={(e) => {
                  e.preventDefault();
                  update(pos, null);
                }}
              >
                Remove
              </button>
            </summary>
            {mine.length > 0 && (
              <ul role="alert" className="list-disc px-3 pb-2 pl-8 text-[12px] text-bad-fg">
                {mine.map((r) => (
                  <li key={r.key}>{r.problem}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-col divide-y divide-line border-t border-line px-2">
              {fields.map((f) => (
                <FieldRow
                  key={f.key}
                  field={f}
                  view={view}
                  config={base}
                  draft={item.values}
                  idPrefix={`${field.key}-${String(pos)}-`}
                  inEntry
                  locked={locked}
                  onChange={(k, v) => {
                    if (isListDraft(v)) return;
                    update(pos, { ...item, values: { ...item.values, [k]: v } });
                  }}
                  onRevert={(k) => {
                    update(pos, {
                      ...item,
                      values: Object.fromEntries(
                        Object.entries(item.values).filter(([x]) => x !== k),
                      ),
                    });
                  }}
                />
              ))}
            </div>
          </details>
        );
      })}
      {removed.map((i) => {
        const origin = asRecord(entries[i]);
        const head = entryHeading({ origin: i, values: {} }, origin, i);
        return (
          <div
            key={`removed-${String(i)}`}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-[12.5px] text-muted"
          >
            <span className="line-through">{head.title}</span>
            {head.id !== null && <code className="font-mono text-[11.5px]">{head.id}</code>}
            <Badge tone="warn">removed</Badge>
            <button
              type="button"
              className="y-link ml-auto text-[11.5px]"
              disabled={locked}
              onClick={() => {
                onChange({ items: [...draft.items, { origin: i, values: {} }] });
              }}
            >
              Restore
            </button>
          </div>
        );
      })}
      {listProblems
        .filter((p) => p.startsWith(`${field.key}:`))
        .map((p) => (
          <p key={p} className="text-[11.5px] text-bad-fg" role="alert">
            {p.slice(field.key.length + 2)}
          </p>
        ))}
      <button
        type="button"
        className="y-btn self-start"
        data-size="sm"
        disabled={locked || atMax}
        onClick={() => {
          onChange({ items: [...items, { origin: null, values: {} }] });
        }}
      >
        <IconPlus className="size-4" />
        Add {word}
      </button>
    </div>
  );
}

/**
 * The form built from the config's schema: one collapsible card per top-level key, a search over
 * keys and their meanings, and a filter for edited keys or keys that differ from their default.
 */
export function SettingsForm({
  view,
  config,
  fields,
  draft,
  onChange,
  onRevert,
  locked,
}: {
  view: ConfigView;
  /** The config the edits started from (defaults filled in). */
  config: Readonly<Record<string, unknown>>;
  fields: readonly ConfigField[];
  draft: ConfigDraft;
  onChange: (key: string, v: DraftEntry) => void;
  onRevert: (key: string) => void;
  locked: boolean;
}) {
  const rules = ruleProblems(fields, draft, config);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FieldFilter>('all');
  const shown = filterFields(fields, { query, filter, draft, config });
  const sections = groupSections(shown, view.descriptions);
  const narrowed = query !== '' || filter !== 'all';
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          label="Search keys"
          placeholder="Search keys and meanings (budget, quiet…)"
          value={query}
          onChange={setQuery}
          className="min-w-[16rem] flex-1"
        />
        <Segmented
          label="Show"
          value={filter}
          options={FILTERS}
          onChange={(v) => {
            setFilter(v);
          }}
        />
        <span className="text-[12px] text-muted tabular-nums">
          {shown.length} of {fields.length} keys
        </span>
      </div>
      {sections.length === 0 ? (
        <EmptyState>
          {filter === 'changed' && query === ''
            ? 'No edits yet.'
            : 'No key matches. Try another word, or show all keys.'}
        </EmptyState>
      ) : (
        sections.map((s) => {
          const edited = s.fields.filter((f) => isFieldChanged(f, draft, config)).length;
          return (
            <details
              // Remount when the search or filter starts or ends, so matches open by themselves.
              key={`${s.id}-${narrowed ? 'open' : 'closed'}`}
              open={narrowed || s.id === 'general'}
              className="group y-card"
            >
              <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 select-none [&::-webkit-details-marker]:hidden">
                <IconChevron className="size-3.5 text-muted transition-transform group-open:rotate-90" />
                <h2 className="y-card-title font-mono">{s.title}</h2>
                {s.description !== undefined && (
                  <span className="hidden truncate text-[12px] text-muted md:inline">
                    {s.description}
                  </span>
                )}
                <span className="ml-auto flex shrink-0 items-center gap-2 text-[12px] text-muted">
                  {edited > 0 && <Badge tone="info">{edited} edited</Badge>}
                  {s.fields.length} {s.fields.length === 1 ? 'key' : 'keys'}
                </span>
              </summary>
              <div className="flex flex-col divide-y divide-line border-t border-line px-3 pb-1">
                {s.fields.map((f) => (
                  <FieldRow
                    key={f.key}
                    field={f}
                    view={view}
                    config={config}
                    draft={draft}
                    onChange={onChange}
                    onRevert={onRevert}
                    locked={locked}
                    rules={rules}
                  />
                ))}
              </div>
            </details>
          );
        })
      )}
    </div>
  );
}

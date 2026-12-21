import { useState } from 'react';
import {
  cronPreview,
  differsFromDefault,
  envOf,
  envUnder,
  filterFields,
  groupSections,
  inputText,
  isFieldChanged,
  parseFieldInput,
  valueAt,
  type ConfigDraft,
  type ConfigField,
  type ConfigView,
  type DraftValue,
  type FieldFilter,
} from '../lib/settings';
import { IconChevron, IconLock } from './icons';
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
export function boundsText(f: Pick<ConfigField, 'min' | 'max' | 'minExclusive' | 'maxExclusive'>) {
  const lo =
    f.min === undefined ? null : `${f.minExclusive === true ? 'more than' : 'at least'} ${f.min}`;
  const hi =
    f.max === undefined ? null : `${f.maxExclusive === true ? 'less than' : 'at most'} ${f.max}`;
  if (lo !== null && hi !== null && f.minExclusive !== true && f.maxExclusive !== true)
    return `${String(f.min)} – ${String(f.max)}`;
  return [lo, hi].filter((x) => x !== null).join(', ');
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
}: {
  field: ConfigField;
  view: Pick<ConfigView, 'env'>;
  config: Readonly<Record<string, unknown>> | null;
  draft: ConfigDraft;
  onChange: (key: string, v: DraftValue) => void;
  onRevert: (key: string) => void;
  /** The whole form is locked (a request is on its way). */
  locked: boolean;
}) {
  const id = `cfg-${field.key}`;
  const descId = `${id}-desc`;
  const current = valueAt(config, field.path);
  const input = draft[field.key];
  const changed = isFieldChanged(field, draft, config);
  const parsed = input === undefined ? null : parseFieldInput(field, input);
  const problem = parsed !== null && !parsed.ok ? parsed.problem : null;
  const parent = field.path.slice(1, -1).join('.');
  const env = field.envKey ? envOf(view, field.key) : null;
  const nested = field.kind === 'json' ? envUnder(view, field.key) : [];
  const cron =
    field.name === 'cron' && field.kind === 'string'
      ? cronPreview(typeof input === 'string' ? input : inputText(current))
      : null;
  const bounds = field.kind === 'integer' || field.kind === 'number' ? boundsText(field) : '';
  return (
    <div
      className={`grid gap-x-6 gap-y-2 border-l-2 py-3 pr-1 pl-3 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] ${
        changed ? 'border-brand bg-brand/5' : 'border-transparent'
      }`}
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
        {field.kind === 'json' ? (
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
        {input !== undefined && (
          <button
            type="button"
            className="y-link self-start text-[11.5px]"
            onClick={() => {
              onRevert(field.key);
            }}
          >
            Undo edit
          </button>
        )}
      </div>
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
  onChange: (key: string, v: DraftValue) => void;
  onRevert: (key: string) => void;
  locked: boolean;
}) {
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

import { z } from 'zod';

/*
 * The Settings page: the live config file as yuki-core reports it (`GET /api/v1/config`, contract
 * 2.17.0), the form built from its JSON Schema, and the edits sent as a `config_apply` request.
 * The schema, the descriptions and the read-only patterns all come from the core, so the form
 * follows the installed release without a change here. Nothing in the view is ever a secret:
 * environment variables are reported by name with whether they are set.
 */

/** `GET /api/v1/config` (unknown fields are ignored, so a newer core still parses). */
export const configViewSchema = z.object({
  file: z.string(),
  text: z.string(),
  base: z.string(),
  config: z.record(z.string(), z.unknown()).nullable(),
  problems: z.array(z.string()),
  deprecations: z.array(z.string()),
  schema: z.record(z.string(), z.unknown()),
  descriptions: z.record(z.string(), z.string()),
  readOnly: z.array(z.string()),
  env: z.array(z.object({ key: z.string(), name: z.string(), set: z.boolean() })),
});
export type ConfigView = z.infer<typeof configViewSchema>;

/** `GET /admin/config/history`: saved versions, newest first. */
export const configHistorySchema = z.object({
  versions: z.array(
    z.object({
      id: z.string(),
      createdAt: z.string(),
      requestId: z.string(),
      action: z.string(),
      sha256: z.string(),
      paths: z.array(z.string()),
      note: z.string().optional(),
    }),
  ),
});
export type ConfigVersion = z.infer<typeof configHistorySchema>['versions'][number];

/** `GET /admin/config/history/:id`: the text of one saved file. */
export const configVersionTextSchema = z.object({ id: z.string(), text: z.string() });

/** Query keys of the Settings page (invalidate `settingsKeys.all` after a change). */
export const settingsKeys = {
  all: ['settings'] as const,
  view: ['settings', 'view'] as const,
  history: ['settings', 'history'] as const,
  version: (id: string) => ['settings', 'version', id] as const,
};

/** The admin actions of the Settings page (its Requests list). */
export const CONFIG_ACTIONS = ['config_apply', 'config_rollback'] as const;

/** Longest note of a config change (the same limit as the persona's). */
export const CONFIG_MAX_NOTE = 200;

/** Most key changes in one apply (the contract's limit). */
export const CONFIG_MAX_CHANGES = 200;

/**
 * What kind of control a key gets. `list` is a list of texts (one per line), `objects` a list of
 * entries with fixed keys (each edited key by key, e.g. `discord.channels`). `json` is shown
 * read-only (edit it in the YAML tab).
 */
export type FieldKind =
  'boolean' | 'enum' | 'integer' | 'number' | 'string' | 'list' | 'objects' | 'json';

/** What one text must be: of a `string` key, or each line of a `list` key. */
export interface TextRules {
  /** The allowed values (an enum). */
  options?: string[];
  /** A regular expression the text must match (from the schema). */
  pattern?: string;
  minLength?: number;
  maxLength?: number;
}

/** One key of the config as the form shows it. */
export interface ConfigField {
  /** The key path, e.g. `['llm', 'budget', 'daily_usd']`. */
  path: string[];
  /** The dotted path, e.g. `llm.budget.daily_usd` (the key of the descriptions). */
  key: string;
  /** The last key, e.g. `daily_usd`. */
  name: string;
  /** The top-level key it belongs to (`general` for top-level values and `owner`). */
  section: string;
  kind: FieldKind;
  /** The allowed values of an enum. */
  options?: string[];
  min?: number;
  max?: number;
  /** The bound itself is not allowed (`exclusiveMinimum` / `exclusiveMaximum`). */
  minExclusive?: boolean;
  maxExclusive?: boolean;
  /** What the text of a `string` key must be. */
  text?: TextRules;
  /** What each line of a `list` key must be. */
  item?: TextRules;
  /** How many lines a `list` key (or entries an `objects` key) may have. */
  minItems?: number;
  maxItems?: number;
  /**
   * The keys of one entry of an `objects` key, with paths and keys relative to the entry
   * (`conversation.mode`); descriptions and read-only patterns are read at the full path.
   */
  itemFields?: ConfigField[];
  /** `null` is a valid value (an empty input means null). */
  nullable: boolean;
  /** The key may be left out of the file (an empty input removes it). */
  optional: boolean;
  /** Whether the schema has a default, and which. */
  hasDefault: boolean;
  defaultValue?: unknown;
  description?: string;
  /** The web may not change it (`readOnly` patterns): change it on the server. */
  readOnly: boolean;
  /** The key names an environment variable (`*_env`). */
  envKey: boolean;
}

/** The section of top-level values and of `owner`. */
export const GENERAL_SECTION = 'general';

type JsonNode = Record<string, unknown>;

const isRecord = (v: unknown): v is JsonNode =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A schema node without a `null` branch: `anyOf: [X, {type: null}]` is X, nullable. */
function unwrapNullable(node: JsonNode): { node: JsonNode; nullable: boolean } {
  const any = node.anyOf;
  if (Array.isArray(any)) {
    const branches = any.filter(isRecord);
    const rest = branches.filter((b) => b.type !== 'null');
    if (rest.length === 1 && branches.length === 2 && rest[0] !== undefined) {
      const inner = rest[0];
      return {
        node: { ...inner, ...('default' in node ? { default: node.default } : {}) },
        nullable: true,
      };
    }
  }
  if (Array.isArray(node.type) && node.type.includes('null')) {
    const types = node.type.filter((t) => t !== 'null');
    return { node: { ...node, type: types.length === 1 ? types[0] : types }, nullable: true };
  }
  return { node, nullable: false };
}

/** Whether a schema node is an object with fixed keys (the form walks into it). */
function isFixedObject(node: JsonNode): boolean {
  return (
    node.type === 'object' &&
    isRecord(node.properties) &&
    (node.additionalProperties === undefined || node.additionalProperties === false)
  );
}

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/**
 * Whether a key path may not be changed from the web, by the core's patterns: `a.*` is every
 * key under `a`, `a.b` that key and everything under it, `*_env` every key with that ending at
 * any depth.
 */
export function isReadOnlyKey(path: readonly string[], patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    if (pattern.startsWith('*')) {
      const suffix = pattern.slice(1);
      return suffix !== '' && path.some((k) => k.endsWith(suffix));
    }
    const parts = pattern.split('.');
    // `*` is any one key, also in the middle (`slowloop.backup.targets.*.repository`).
    const same = (p: string, i: number): boolean => p === '*' || path[i] === p;
    if (parts.at(-1) === '*') {
      const prefix = parts.slice(0, -1);
      return path.length > prefix.length && prefix.every(same);
    }
    return path.length >= parts.length && parts.every(same);
  });
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** The bound of a schema node, left out when it is zod's integer bound (±2^53−1). */
const bound = (v: unknown): number | undefined => {
  const n = num(v);
  return n !== undefined && Math.abs(n) < Number.MAX_SAFE_INTEGER ? n : undefined;
};

/** The rules of a string schema node (enum, pattern, lengths). */
function textRulesOf(node: JsonNode): TextRules {
  const options = Array.isArray(node.enum)
    ? node.enum.filter((e): e is string => typeof e === 'string')
    : [];
  const pattern = str(node.pattern);
  const minLength = bound(node.minLength);
  const maxLength = bound(node.maxLength);
  return {
    ...(options.length > 0 ? { options } : {}),
    ...(pattern !== undefined ? { pattern } : {}),
    ...(minLength !== undefined ? { minLength } : {}),
    ...(maxLength !== undefined ? { maxLength } : {}),
  };
}

type ViewInfo = Pick<ConfigView, 'descriptions' | 'readOnly'>;

/**
 * The leaf of one schema node (a value the form shows as one control). `base` is the path of
 * the list an entry key belongs to (empty for a key of the config itself): the field's path and
 * key are relative to the entry, its description and read-only patterns are read at the full path.
 */
function leafOf(
  raw: JsonNode,
  path: string[],
  optional: boolean,
  view: ViewInfo,
  base: readonly string[] = [],
): ConfigField {
  const { node, nullable } = unwrapNullable(raw);
  const key = path.join('.');
  const full = [...base, ...path];
  const name = path[path.length - 1] ?? key;
  const type = node.type;
  const readOnly = isReadOnlyKey(full, view.readOnly);
  const enumValues = Array.isArray(node.enum)
    ? node.enum.filter((e): e is string => typeof e === 'string')
    : undefined;
  const items = isRecord(node.items) ? unwrapNullable(node.items).node : undefined;
  // A list of texts is edited one per line; a list of entries with fixed keys entry by entry
  // (only at the top level, and never when an entry names an environment variable).
  const itemFields =
    type === 'array' && items !== undefined && isFixedObject(items) && base.length === 0
      ? walkObject(items, [], full, view)
      : undefined;
  const kind: FieldKind =
    enumValues !== undefined && enumValues.length > 0
      ? 'enum'
      : type === 'boolean'
        ? 'boolean'
        : type === 'integer'
          ? 'integer'
          : type === 'number'
            ? 'number'
            : type === 'string'
              ? 'string'
              : type === 'array' && items?.type === 'string'
                ? 'list'
                : itemFields !== undefined && !readOnly && !itemFields.some((f) => f.envKey)
                  ? 'objects'
                  : 'json';
  const exMin = num(node.exclusiveMinimum);
  const exMax = num(node.exclusiveMaximum);
  const min = exMin ?? num(node.minimum);
  const max = exMax ?? num(node.maximum);
  const description = view.descriptions[full.join('.')];
  const text = kind === 'string' ? textRulesOf(node) : undefined;
  const minItems = bound(node.minItems);
  const maxItems = bound(node.maxItems);
  const top = base.length > 0 ? base : path;
  return {
    path,
    key,
    name,
    section: top.length === 1 || top[0] === 'owner' ? GENERAL_SECTION : (top[0] ?? key),
    kind,
    ...(kind === 'enum' && enumValues !== undefined ? { options: enumValues } : {}),
    // The integer bounds of zod (±2^53−1) say nothing to a person.
    ...(min !== undefined && Math.abs(min) < Number.MAX_SAFE_INTEGER ? { min } : {}),
    ...(max !== undefined && Math.abs(max) < Number.MAX_SAFE_INTEGER ? { max } : {}),
    ...(exMin !== undefined ? { minExclusive: true } : {}),
    ...(exMax !== undefined ? { maxExclusive: true } : {}),
    ...(text !== undefined && Object.keys(text).length > 0 ? { text } : {}),
    ...(kind === 'list' && items !== undefined ? { item: textRulesOf(items) } : {}),
    ...((kind === 'list' || kind === 'objects') && minItems !== undefined ? { minItems } : {}),
    ...((kind === 'list' || kind === 'objects') && maxItems !== undefined ? { maxItems } : {}),
    ...(kind === 'objects' && itemFields !== undefined ? { itemFields } : {}),
    nullable,
    optional,
    hasDefault: 'default' in node,
    ...('default' in node ? { defaultValue: node.default } : {}),
    ...(description !== undefined ? { description } : {}),
    readOnly,
    envKey: name.endsWith('_env'),
  };
}

/** The keys of an object schema node as fields, walking into objects with fixed keys. */
function walkObject(
  node: JsonNode,
  at: string[],
  base: readonly string[],
  view: ViewInfo,
): ConfigField[] {
  const out: ConfigField[] = [];
  const props = isRecord(node.properties) ? node.properties : {};
  const required = Array.isArray(node.required) ? node.required : [];
  for (const [k, child] of Object.entries(props)) {
    if (!isRecord(child)) continue;
    const path = [...at, k];
    const { node: inner } = unwrapNullable(child);
    if (isFixedObject(inner)) out.push(...walkObject(inner, path, base, view));
    else out.push(leafOf(child, path, !required.includes(k) && !('default' in child), view, base));
  }
  return out;
}

/**
 * Every key of the config as a form field, in the schema's order: objects with fixed keys are
 * walked into; a list of texts is a `list` field and a list of entries with fixed keys
 * (`discord.channels`) an `objects` field; maps (`llm.capabilities`) and other arrays are one
 * `json` field each, shown read-only.
 */
export function flattenSchema(
  view: Pick<ConfigView, 'schema' | 'descriptions' | 'readOnly'>,
): ConfigField[] {
  return walkObject(view.schema, [], [], view);
}

/** A section of the form: its top-level key and fields, in the schema's order. */
export interface ConfigSection {
  id: string;
  title: string;
  description?: string;
  fields: ConfigField[];
}

/** The form's sections: "General" first (top-level values and `owner`), then each top-level key. */
export function groupSections(
  fields: readonly ConfigField[],
  descriptions: Readonly<Record<string, string>>,
): ConfigSection[] {
  const order: string[] = [];
  const by = new Map<string, ConfigField[]>();
  for (const f of fields) {
    if (!by.has(f.section)) {
      by.set(f.section, []);
      order.push(f.section);
    }
    by.get(f.section)?.push(f);
  }
  const ids = [
    ...(order.includes(GENERAL_SECTION) ? [GENERAL_SECTION] : []),
    ...order.filter((s) => s !== GENERAL_SECTION),
  ];
  return ids.map((id) => {
    const description = id === GENERAL_SECTION ? undefined : descriptions[id];
    return {
      id,
      title: id === GENERAL_SECTION ? 'General' : id,
      ...(description !== undefined ? { description } : {}),
      fields: by.get(id) ?? [],
    };
  });
}

/** The value at a key path of a parsed config, or undefined. */
export function valueAt(doc: unknown, path: readonly string[]): unknown {
  let v: unknown = doc;
  for (const k of path) {
    if (!isRecord(v)) return undefined;
    v = v[k];
  }
  return v;
}

/** Whether two config values are the same (JSON equality). */
export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * What the owner typed into a field: a boolean for a switch, otherwise the text of the input
 * (a number stays text until it is sent, so a half-typed `0.` is not lost; a list is its lines).
 */
export type DraftValue = boolean | string;

/**
 * One entry of an `objects` key as edited: the index it has in the loaded file (null for a new
 * entry) and what was typed into its keys, by relative key (`conversation.mode`).
 */
export interface ItemDraft {
  readonly origin: number | null;
  readonly values: Readonly<Record<string, DraftValue>>;
}

/**
 * The edits of an `objects` key: the entries that stay (a loaded entry left out is removed) and
 * the new ones. Kept entries stay in their order, new ones come after them.
 */
export interface ListDraft {
  readonly items: readonly ItemDraft[];
}

/** The edit of one key: a value typed into a control, or the entries of an `objects` key. */
export type DraftEntry = DraftValue | ListDraft;

/** The form's edits by dotted key. */
export type ConfigDraft = Readonly<Record<string, DraftEntry>>;

/** Whether an edit is the entries of an `objects` key. */
export function isListDraft(entry: DraftEntry | undefined): entry is ListDraft {
  return typeof entry === 'object';
}

/** The typed value of an edit (undefined for none, or for the entries of an `objects` key). */
export function draftValue(entry: DraftEntry | undefined): DraftValue | undefined {
  return typeof entry === 'object' ? undefined : entry;
}

/** The text an input shows for a value. */
export function inputText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** The text a `list` key's input shows: one item per line. */
export function listText(value: unknown): string {
  if (Array.isArray(value)) return value.map((v) => inputText(v)).join('\n');
  return inputText(value);
}

/** The result of reading a field's input: a value to set, the key removed, or why not. */
export type ParsedInput =
  | { ok: true; remove: false; value: unknown }
  | { ok: true; remove: true }
  | { ok: false; problem: string };

const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

/** Whether a text matches a schema pattern (a pattern this browser cannot read is not checked). */
function matchesPattern(pattern: string, text: string): boolean {
  try {
    return new RegExp(pattern).test(text);
  } catch {
    return true;
  }
}

/** Why a text breaks its rules, or null. */
function textProblem(rules: TextRules | undefined, text: string): string | null {
  if (rules === undefined) return null;
  if (rules.options !== undefined && !rules.options.includes(text))
    return `one of ${rules.options.join(', ')}`;
  if (rules.minLength !== undefined && text.length < rules.minLength)
    return `at least ${plural(rules.minLength, 'character', 'characters')}`;
  if (rules.maxLength !== undefined && text.length > rules.maxLength)
    return `at most ${plural(rules.maxLength, 'character', 'characters')}`;
  if (rules.pattern !== undefined && !matchesPattern(rules.pattern, text))
    return `not in the expected form (${rules.pattern})`;
  return null;
}

/** A `list` key's input (one item per line; blank lines are dropped) as a list. */
function parseListInput(field: ConfigField, text: string): ParsedInput {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
  if (lines.length === 0) {
    if (field.nullable) return { ok: true, remove: false, value: null };
    if (field.optional) return { ok: true, remove: true };
  }
  if (field.minItems !== undefined && lines.length < field.minItems)
    return { ok: false, problem: `needs at least ${plural(field.minItems, 'line', 'lines')}` };
  if (field.maxItems !== undefined && lines.length > field.maxItems)
    return { ok: false, problem: `at most ${plural(field.maxItems, 'line', 'lines')}` };
  for (const [i, line] of lines.entries()) {
    const problem = textProblem(field.item, line);
    if (problem !== null) return { ok: false, problem: `line ${String(i + 1)}: ${problem}` };
  }
  return { ok: true, remove: false, value: lines };
}

/** A field's input as the value the file gets (numbers as numbers, booleans as booleans). */
export function parseFieldInput(field: ConfigField, input: DraftValue): ParsedInput {
  if (field.kind === 'boolean') {
    if (typeof input === 'boolean') return { ok: true, remove: false, value: input };
    return { ok: false, problem: 'not a yes/no value' };
  }
  const text = typeof input === 'string' ? input : String(input);
  if (field.kind === 'list') return parseListInput(field, text);
  const t = text.trim();
  if (t === '') {
    if (field.nullable) return { ok: true, remove: false, value: null };
    if (field.optional) return { ok: true, remove: true };
    if (field.kind === 'string') {
      const problem = textProblem(field.text, '');
      return problem === null ? { ok: true, remove: false, value: '' } : { ok: false, problem };
    }
    return { ok: false, problem: 'enter a value' };
  }
  if (field.kind === 'integer' || field.kind === 'number') {
    const n = Number(t);
    if (!Number.isFinite(n)) return { ok: false, problem: 'not a number' };
    if (field.kind === 'integer' && !Number.isInteger(n))
      return { ok: false, problem: 'must be a whole number' };
    if (field.min !== undefined && (field.minExclusive === true ? n <= field.min : n < field.min))
      return {
        ok: false,
        problem: `must be ${field.minExclusive === true ? 'more than' : 'at least'} ${String(field.min)}`,
      };
    if (field.max !== undefined && (field.maxExclusive === true ? n >= field.max : n > field.max))
      return {
        ok: false,
        problem: `must be ${field.maxExclusive === true ? 'less than' : 'at most'} ${String(field.max)}`,
      };
    return { ok: true, remove: false, value: n };
  }
  if (field.kind === 'enum') {
    if (field.options !== undefined && !field.options.includes(t))
      return { ok: false, problem: `one of ${field.options.join(', ')}` };
    return { ok: true, remove: false, value: t };
  }
  if (field.kind === 'string') {
    const problem = textProblem(field.text, text);
    return problem === null ? { ok: true, remove: false, value: text } : { ok: false, problem };
  }
  return { ok: false, problem: 'edit this key in the YAML tab' };
}

/** Whether the draft holds a change of this field (it differs from the loaded value). */
export function isFieldChanged(
  field: ConfigField,
  draft: ConfigDraft,
  config: Readonly<Record<string, unknown>> | null,
): boolean {
  const entry = draft[field.key];
  if (entry === undefined) return false;
  if (field.kind === 'objects') {
    if (!isListDraft(entry)) return false;
    const r = objectListChanges(field, entry, config);
    return r.changes.length > 0 || r.problems.length > 0;
  }
  const input = draftValue(entry);
  if (input === undefined) return false;
  const parsed = parseFieldInput(field, input);
  const current = valueAt(config, field.path);
  if (!parsed.ok) return true;
  if (parsed.remove) return current !== undefined;
  // A cleared input of a key that is not in the file leaves it out, as before.
  if (current === undefined && parsed.value === null) return false;
  return !sameValue(parsed.value, current);
}

/** Whether the loaded value differs from the schema's default (keys without a default: never). */
export function differsFromDefault(
  field: ConfigField,
  config: Readonly<Record<string, unknown>> | null,
): boolean {
  if (!field.hasDefault) return false;
  return !sameValue(valueAt(config, field.path), field.defaultValue);
}

/**
 * One change of a `config_apply`: set a key, or remove it. A path holds the index of a list
 * entry as a number (`['discord', 'channels', 0, 'name']`).
 */
export type ConfigChange =
  { path: (string | number)[]; value: unknown } | { path: (string | number)[]; remove: true };

/** A line of the review: key, old value and new value (as text), or why the input is invalid. */
export interface ReviewLine {
  key: string;
  before: string;
  after: string;
  problem: string | null;
}

/** The text of a value in the review. */
export function reviewText(value: unknown): string {
  if (value === undefined) return '(not set)';
  return JSON.stringify(value);
}

/** The dotted key of a list entry or a key in it, as the core writes it: `discord.channels[0].name`. */
export function entryKey(listKey: string, index: number, key?: string): string {
  return `${listKey}[${String(index)}]${key !== undefined ? `.${key}` : ''}`;
}

/** The loaded entries of a list key ([] when it has none). */
export function entriesAt(
  config: Readonly<Record<string, unknown>> | null,
  path: readonly string[],
): unknown[] {
  const v = valueAt(config, path);
  return Array.isArray(v) ? (v as unknown[]) : [];
}

/** The draft of an `objects` key before any edit: every loaded entry, unchanged. */
export function listDraftOf(
  field: ConfigField,
  config: Readonly<Record<string, unknown>> | null,
): ListDraft {
  return { items: entriesAt(config, field.path).map((_, i) => ({ origin: i, values: {} })) };
}

/** The entries in the order the file will have them: kept ones by their index, then new ones. */
export function orderedItems(draft: ListDraft): ItemDraft[] {
  const kept = draft.items
    .filter((i) => i.origin !== null)
    .sort((a, b) => (a.origin ?? 0) - (b.origin ?? 0));
  return [...kept, ...draft.items.filter((i) => i.origin === null)];
}

const setAt = (obj: JsonNode, path: readonly string[], value: unknown): void => {
  let at = obj;
  for (const [i, k] of path.entries()) {
    if (i === path.length - 1) at[k] = value;
    else {
      const next = at[k];
      if (isRecord(next)) at = next;
      else {
        const made: JsonNode = {};
        at[k] = made;
        at = made;
      }
    }
  }
};

/** The keys of an entry the form can edit. */
const editableItemFields = (field: ConfigField): ConfigField[] =>
  (field.itemFields ?? []).filter((f) => !f.readOnly && f.kind !== 'json' && f.kind !== 'objects');

/**
 * The values a new entry starts from: every key's default, so its inputs show what the daemon
 * would use and only what differs from it is written.
 */
export function entryDefaults(field: ConfigField): Record<string, unknown> {
  const out: JsonNode = {};
  for (const f of field.itemFields ?? [])
    if (f.hasDefault && f.defaultValue !== undefined) setAt(out, f.path, f.defaultValue);
  return out;
}

/** What a loaded entry was, as a record ({} for a new one or an entry that is not an object). */
function originOf(item: ItemDraft, entries: readonly unknown[]): JsonNode | null {
  if (item.origin === null) return null;
  const v = entries[item.origin];
  return isRecord(v) ? v : {};
}

/** A new entry from what was typed (keys equal to their default are left out), or why not. */
function newEntryValue(
  field: ConfigField,
  values: ItemDraft['values'],
): { value: JsonNode; problems: string[] } {
  const value: JsonNode = {};
  const problems: string[] = [];
  const defaults = entryDefaults(field);
  for (const f of editableItemFields(field)) {
    const input = values[f.key];
    if (input === undefined) {
      if (!f.optional && !f.hasDefault && !f.nullable) problems.push(`${f.key}: enter a value`);
      continue;
    }
    const parsed = parseFieldInput(f, input);
    if (!parsed.ok) problems.push(`${f.key}: ${parsed.problem}`);
    else if (parsed.remove) continue;
    // A key left at its default is not written: the daemon fills it in.
    else if (!(f.hasDefault && sameValue(parsed.value, valueAt(defaults, f.path))))
      setAt(value, f.path, parsed.value);
  }
  return { value, problems };
}

/**
 * The changes of an `objects` key: edited keys of kept entries at their loaded index, then the
 * removed entries from the last one down (so the indexes before them stay right), then the new
 * entries appended. Each edit becomes its own change, so the rest of the file (comments
 * included) stays as it was.
 */
export function objectListChanges(
  field: ConfigField,
  draft: ListDraft,
  config: Readonly<Record<string, unknown>> | null,
): { changes: ConfigChange[]; lines: ReviewLine[]; problems: string[] } {
  const changes: ConfigChange[] = [];
  const lines: ReviewLine[] = [];
  const problems: string[] = [];
  const entries = entriesAt(config, field.path);
  const items = orderedItems(draft);
  for (const item of items) {
    const origin = originOf(item, entries);
    if (origin === null || item.origin === null) continue;
    for (const f of editableItemFields(field)) {
      const input = item.values[f.key];
      if (input === undefined || !isFieldChanged(f, item.values, origin)) continue;
      const key = entryKey(field.key, item.origin, f.key);
      const parsed = parseFieldInput(f, input);
      const before = reviewText(valueAt(origin, f.path));
      const path = [...field.path, item.origin, ...f.path];
      if (!parsed.ok) {
        problems.push(`${key}: ${parsed.problem}`);
        lines.push({ key, before, after: inputText(input), problem: parsed.problem });
      } else if (parsed.remove) {
        changes.push({ path, remove: true });
        lines.push({ key, before, after: '(removed)', problem: null });
      } else {
        changes.push({ path, value: parsed.value });
        lines.push({ key, before, after: reviewText(parsed.value), problem: null });
      }
    }
  }
  const kept = new Set(items.map((i) => i.origin));
  const removed = entries.map((_, i) => i).filter((i) => !kept.has(i));
  for (const i of [...removed].reverse()) {
    changes.push({ path: [...field.path, i], remove: true });
    lines.push({
      key: entryKey(field.key, i),
      before: reviewText(entries[i]),
      after: '(removed)',
      problem: null,
    });
  }
  let next = entries.length - removed.length;
  for (const item of items) {
    if (item.origin !== null) continue;
    const key = entryKey(field.key, next);
    const built = newEntryValue(field, item.values);
    const after = reviewText(built.value);
    if (built.problems.length > 0) {
      problems.push(...built.problems.map((p) => `${key}.${p}`));
      lines.push({ key, before: '(not set)', after, problem: built.problems.join('; ') });
    } else {
      changes.push({ path: [...field.path, next], value: built.value });
      lines.push({ key, before: '(not set)', after, problem: null });
    }
    next += 1;
  }
  const count = items.length;
  if (field.maxItems !== undefined && count > field.maxItems)
    problems.push(`${field.key}: at most ${plural(field.maxItems, 'entry', 'entries')}`);
  if (field.minItems !== undefined && count < field.minItems)
    problems.push(`${field.key}: needs at least ${plural(field.minItems, 'entry', 'entries')}`);
  return { changes, lines, problems };
}

/** A rule across keys the form checks before sending, so a refusal does not cost a step-up. */
export interface RuleProblem {
  /** The key it is about, e.g. `discord.channels[1].audience`. */
  key: string;
  /** The entry's position in the edited list. */
  index: number;
  problem: string;
}

/** A switch's value after the edits (the loaded value, or the default). */
function effectiveSwitch(
  fields: readonly ConfigField[],
  key: string,
  draft: ConfigDraft,
  config: Readonly<Record<string, unknown>> | null,
  fallback: boolean,
): boolean {
  const input = draftValue(draft[key]);
  if (typeof input === 'boolean') return input;
  const f = fields.find((x) => x.key === key);
  const v = f !== undefined ? valueAt(config, f.path) : undefined;
  if (typeof v === 'boolean') return v;
  return typeof f?.defaultValue === 'boolean' ? f.defaultValue : fallback;
}

/**
 * The rules the core's loader holds for Discord channels, checked on the edited channels: a
 * private channel needs an audience, and while Discord is on a public channel needs the n-gram
 * output guard (`output_guard.ngram: true`).
 */
export function ruleProblems(
  fields: readonly ConfigField[],
  draft: ConfigDraft,
  config: Readonly<Record<string, unknown>> | null,
): RuleProblem[] {
  const channels = fields.find((f) => f.key === 'discord.channels' && f.kind === 'objects');
  if (channels === undefined) return [];
  const ngram = effectiveSwitch(fields, 'output_guard.ngram', draft, config, true);
  const enabled = effectiveSwitch(fields, 'discord.enabled', draft, config, true);
  const entry = draft[channels.key];
  const list = isListDraft(entry) ? entry : listDraftOf(channels, config);
  const entries = entriesAt(config, channels.path);
  const defaults = entryDefaults(channels);
  const out: RuleProblem[] = [];
  orderedItems(list).forEach((item, index) => {
    const origin = originOf(item, entries) ?? defaults;
    const valueOf = (key: string): unknown => {
      const f = channels.itemFields?.find((x) => x.key === key);
      if (f === undefined) return undefined;
      const input = item.values[key];
      if (input !== undefined) {
        const parsed = parseFieldInput(f, input);
        if (parsed.ok) return parsed.remove ? undefined : parsed.value;
      }
      return valueAt(origin, f.path) ?? f.defaultValue;
    };
    const visibility = valueOf('visibility') ?? 'public';
    const audience = valueOf('audience');
    if (visibility === 'private' && !(Array.isArray(audience) && audience.length > 0))
      out.push({
        key: entryKey(channels.key, index, 'audience'),
        index,
        problem: 'a private channel needs an audience (person ids, one per line)',
      });
    if (visibility === 'public' && enabled && !ngram)
      out.push({
        key: entryKey(channels.key, index, 'visibility'),
        index,
        problem: 'a public channel needs output_guard.ngram: true',
      });
  });
  return out;
}

/**
 * The changes of the draft against the loaded config, typed for the file, with the review lines,
 * the inputs that are not valid and the broken rules across keys. Unchanged and read-only keys
 * are left out.
 */
export function buildChanges(
  fields: readonly ConfigField[],
  draft: ConfigDraft,
  config: Readonly<Record<string, unknown>> | null,
): { changes: ConfigChange[]; lines: ReviewLine[]; problems: string[]; rules: RuleProblem[] } {
  const changes: ConfigChange[] = [];
  const lines: ReviewLine[] = [];
  const problems: string[] = [];
  for (const f of fields) {
    if (f.readOnly || f.kind === 'json') continue;
    if (f.kind === 'objects') {
      const entry = draft[f.key];
      if (!isListDraft(entry)) continue;
      const r = objectListChanges(f, entry, config);
      changes.push(...r.changes);
      lines.push(...r.lines);
      problems.push(...r.problems);
      continue;
    }
    if (!isFieldChanged(f, draft, config)) continue;
    const input = draftValue(draft[f.key]);
    if (input === undefined) continue;
    const parsed = parseFieldInput(f, input);
    const before = reviewText(valueAt(config, f.path));
    if (!parsed.ok) {
      problems.push(`${f.key}: ${parsed.problem}`);
      lines.push({ key: f.key, before, after: inputText(input), problem: parsed.problem });
      continue;
    }
    if (parsed.remove) {
      changes.push({ path: f.path, remove: true });
      lines.push({ key: f.key, before, after: '(removed)', problem: null });
    } else {
      changes.push({ path: f.path, value: parsed.value });
      lines.push({ key: f.key, before, after: reviewText(parsed.value), problem: null });
    }
  }
  const rules = ruleProblems(fields, draft, config);
  problems.push(...rules.map((r) => `${r.key}: ${r.problem}`));
  return { changes, lines, problems, rules };
}

/** Which fields the form lists. */
export type FieldFilter = 'all' | 'changed' | 'non_default';

/**
 * Whether a field matches a search: every word is in its key or its description (for a list of
 * entries, also in the keys and descriptions of an entry).
 */
export function matchesSearch(field: ConfigField, query: string): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '');
  if (words.length === 0) return true;
  const inner = (field.itemFields ?? []).map((f) => `${f.key} ${f.description ?? ''}`).join(' ');
  const hay = `${field.key} ${field.description ?? ''} ${inner}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The fields to list for a search and a filter. */
export function filterFields(
  fields: readonly ConfigField[],
  input: {
    query: string;
    filter: FieldFilter;
    draft: ConfigDraft;
    config: Readonly<Record<string, unknown>> | null;
  },
): ConfigField[] {
  return fields.filter(
    (f) =>
      matchesSearch(f, input.query) &&
      (input.filter === 'all' ||
        (input.filter === 'changed'
          ? isFieldChanged(f, input.draft, input.config)
          : differsFromDefault(f, input.config))),
  );
}

/** The environment variable a `*_env` key names, by dotted key (`slowloop.backup.targets[0].password_env`). */
export function envOf(
  view: Pick<ConfigView, 'env'>,
  key: string,
): ConfigView['env'][number] | null {
  return view.env.find((e) => e.key === key) ?? null;
}

/** The environment variables named inside an array or map key (e.g. the backup targets). */
export function envUnder(view: Pick<ConfigView, 'env'>, key: string): ConfigView['env'] {
  return view.env.filter((e) => e.key.startsWith(`${key}[`) || e.key.startsWith(`${key}.`));
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * A short reading of a common five-field cron expression ("every day at 03:30", "every Sunday
 * at 04:40", "on day 1 of every month at 05:10", "every 15 minutes"), or null when it is not one
 * of these.
 */
export function cronPreview(expr: string): string | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [m, h, dom, mon, dow] = parts as [string, string, string, string, string];
  const isNum = (s: string, lo: number, hi: number): boolean =>
    /^\d{1,2}$/.test(s) && Number(s) >= lo && Number(s) <= hi;
  const step = /^\*\/(\d{1,2})$/.exec(m);
  if (step !== null && h === '*' && dom === '*' && mon === '*' && dow === '*')
    return `every ${step[1] ?? ''} minutes`;
  if (isNum(m, 0, 59) && h === '*' && dom === '*' && mon === '*' && dow === '*')
    return `every hour at :${pad2(Number(m))}`;
  const hourStep = /^\*\/(\d{1,2})$/.exec(h);
  if (isNum(m, 0, 59) && hourStep !== null && dom === '*' && mon === '*' && dow === '*')
    return `every ${hourStep[1] ?? ''} hours at :${pad2(Number(m))}`;
  if (!isNum(m, 0, 59) || !isNum(h, 0, 23) || mon !== '*') return null;
  const at = `${pad2(Number(h))}:${pad2(Number(m))}`;
  if (dom === '*' && dow === '*') return `every day at ${at}`;
  if (dom === '*' && isNum(dow, 0, 7)) return `every ${WEEKDAYS[Number(dow) % 7] ?? ''} at ${at}`;
  if (dow === '*' && isNum(dom, 1, 31)) return `on day ${dom} of every month at ${at}`;
  return null;
}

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

/** What kind of control a key gets. `json` is shown read-only (edit it in the YAML tab). */
export type FieldKind = 'boolean' | 'enum' | 'integer' | 'number' | 'string' | 'json';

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
    if (parts.at(-1) === '*') {
      const prefix = parts.slice(0, -1);
      return path.length > prefix.length && prefix.every((p, i) => path[i] === p);
    }
    return path.length >= parts.length && parts.every((p, i) => path[i] === p);
  });
}

/** The leaf of one schema node (a value the form shows as one control). */
function leafOf(
  raw: JsonNode,
  path: string[],
  optional: boolean,
  view: Pick<ConfigView, 'descriptions' | 'readOnly'>,
): ConfigField {
  const { node, nullable } = unwrapNullable(raw);
  const key = path.join('.');
  const name = path[path.length - 1] ?? key;
  const type = node.type;
  const enumValues = Array.isArray(node.enum)
    ? node.enum.filter((e): e is string => typeof e === 'string')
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
              : 'json';
  const exMin = num(node.exclusiveMinimum);
  const exMax = num(node.exclusiveMaximum);
  const min = exMin ?? num(node.minimum);
  const max = exMax ?? num(node.maximum);
  const description = view.descriptions[key];
  return {
    path,
    key,
    name,
    section: path.length === 1 || path[0] === 'owner' ? GENERAL_SECTION : (path[0] ?? key),
    kind,
    ...(kind === 'enum' && enumValues !== undefined ? { options: enumValues } : {}),
    // The integer bounds of zod (±2^53−1) say nothing to a person.
    ...(min !== undefined && Math.abs(min) < Number.MAX_SAFE_INTEGER ? { min } : {}),
    ...(max !== undefined && Math.abs(max) < Number.MAX_SAFE_INTEGER ? { max } : {}),
    ...(exMin !== undefined ? { minExclusive: true } : {}),
    ...(exMax !== undefined ? { maxExclusive: true } : {}),
    nullable,
    optional,
    hasDefault: 'default' in node,
    ...('default' in node ? { defaultValue: node.default } : {}),
    ...(description !== undefined ? { description } : {}),
    readOnly: isReadOnlyKey(path, view.readOnly),
    envKey: name.endsWith('_env'),
  };
}

/**
 * Every key of the config as a form field, in the schema's order: objects with fixed keys are
 * walked into; arrays and maps (`llm.capabilities`, `discord.channels`) are one `json` field
 * each, shown read-only.
 */
export function flattenSchema(
  view: Pick<ConfigView, 'schema' | 'descriptions' | 'readOnly'>,
): ConfigField[] {
  const out: ConfigField[] = [];
  const walk = (node: JsonNode, at: string[]): void => {
    const props = isRecord(node.properties) ? node.properties : {};
    const required = Array.isArray(node.required) ? node.required : [];
    for (const [k, child] of Object.entries(props)) {
      if (!isRecord(child)) continue;
      const path = [...at, k];
      const { node: inner } = unwrapNullable(child);
      if (isFixedObject(inner)) walk(inner, path);
      else out.push(leafOf(child, path, !required.includes(k) && !('default' in child), view));
    }
  };
  walk(view.schema, []);
  return out;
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
 * (a number stays text until it is sent, so a half-typed `0.` is not lost).
 */
export type DraftValue = boolean | string;

/** The form's edits by dotted key. */
export type ConfigDraft = Readonly<Record<string, DraftValue>>;

/** The text an input shows for a value. */
export function inputText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** The result of reading a field's input: a value to set, the key removed, or why not. */
export type ParsedInput =
  | { ok: true; remove: false; value: unknown }
  | { ok: true; remove: true }
  | { ok: false; problem: string };

/** A field's input as the value the file gets (numbers as numbers, booleans as booleans). */
export function parseFieldInput(field: ConfigField, input: DraftValue): ParsedInput {
  if (field.kind === 'boolean') {
    if (typeof input === 'boolean') return { ok: true, remove: false, value: input };
    return { ok: false, problem: 'not a yes/no value' };
  }
  const text = typeof input === 'string' ? input : String(input);
  const t = text.trim();
  if (t === '') {
    if (field.nullable) return { ok: true, remove: false, value: null };
    if (field.optional) return { ok: true, remove: true };
    if (field.kind === 'string') return { ok: true, remove: false, value: '' };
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
  if (field.kind === 'string') return { ok: true, remove: false, value: text };
  return { ok: false, problem: 'edit this key in the YAML tab' };
}

/** Whether the draft holds a change of this field (it differs from the loaded value). */
export function isFieldChanged(
  field: ConfigField,
  draft: ConfigDraft,
  config: Readonly<Record<string, unknown>> | null,
): boolean {
  const input = draft[field.key];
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

/** One change of a `config_apply`: set a key, or remove it. */
export type ConfigChange = { path: string[]; value: unknown } | { path: string[]; remove: true };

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

/**
 * The changes of the draft against the loaded config, typed for the file, with the review lines
 * and the inputs that are not valid. Unchanged and read-only keys are left out.
 */
export function buildChanges(
  fields: readonly ConfigField[],
  draft: ConfigDraft,
  config: Readonly<Record<string, unknown>> | null,
): { changes: ConfigChange[]; lines: ReviewLine[]; problems: string[] } {
  const changes: ConfigChange[] = [];
  const lines: ReviewLine[] = [];
  const problems: string[] = [];
  for (const f of fields) {
    if (f.readOnly || f.kind === 'json') continue;
    if (!isFieldChanged(f, draft, config)) continue;
    const input = draft[f.key];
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
  return { changes, lines, problems };
}

/** Which fields the form lists. */
export type FieldFilter = 'all' | 'changed' | 'non_default';

/** Whether a field matches a search: every word is in its key or its description. */
export function matchesSearch(field: ConfigField, query: string): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '');
  if (words.length === 0) return true;
  const hay = `${field.key} ${field.description ?? ''}`.toLowerCase();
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

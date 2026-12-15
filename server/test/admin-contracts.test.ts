import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ADMIN_REQUEST_ID,
  adminRequestSchema,
  adminResultSchema,
  PERSONA_FILE_NAME,
  PERSONA_HISTORY_ID,
  PERSONA_MAX_FILE_BYTES,
  personaApplyParamsSchema,
  personaHistorySchema,
  personaRollbackParamsSchema,
} from '../src/admin-contracts.js';

/** A JSON Schema node, as much of it as this test reads. */
interface Node {
  type?: string;
  properties?: Record<string, Node>;
  required?: string[];
  additionalProperties?: boolean | Node;
  propertyNames?: Node;
  items?: Node;
  pattern?: string;
  enum?: string[];
  const?: string;
  minItems?: number;
  maxItems?: number;
  maxLength?: number;
  'x-contract-version'?: string;
}

function load(name: string): Node {
  return JSON.parse(
    readFileSync(new URL(`../../contracts/${name}`, import.meta.url), 'utf8'),
  ) as Node;
}

const prop = (n: Node, key: string): Node => {
  const p = n.properties?.[key];
  if (p === undefined) throw new Error(`missing property ${key}`);
  return p;
};

/** The JSON Schema's keys and required keys equal the zod object's (and both are strict). */
function expectSameShape(json: Node, schema: z.ZodObject): void {
  expect(json.additionalProperties).toBe(false);
  expect(Object.keys(json.properties ?? {}).sort()).toEqual(Object.keys(schema.shape).sort());
  const required = Object.entries(schema.shape)
    .filter(([, v]) => !(v as z.ZodType).safeParse(undefined).success)
    .map(([k]) => k)
    .sort();
  // `params` is z.unknown() (accepts undefined) but required in the JSON Schema.
  expect([...(json.required ?? [])].filter((k) => k !== 'params').sort()).toEqual(required);
}

const sha = 'a'.repeat(64);
const uuid = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const historyId = '20261215T143005Z-1a2b3c';

describe('admin contract mirror', () => {
  it('copies contract 2.4.0', () => {
    for (const f of [
      'admin-request.schema.json',
      'admin-result.schema.json',
      'persona-apply-params.schema.json',
      'persona-rollback-params.schema.json',
      'persona-history.schema.json',
    ])
      expect(load(f)['x-contract-version']).toBe('2.4.0');
  });

  it('uses the same patterns, limits and enums as the JSON Schemas', () => {
    const apply = load('persona-apply-params.schema.json');
    const files = prop(apply, 'files');
    const file = files.items ?? {};
    expect(prop(file, 'name').pattern).toBe(PERSONA_FILE_NAME.source);
    expect(files.minItems).toBe(1);
    expect(files.maxItems).toBe(20);
    expect(prop(apply, 'note').maxLength).toBe(200);
    expect(prop(apply, 'base').propertyNames?.pattern).toBe(PERSONA_FILE_NAME.source);
    expect((prop(apply, 'base').additionalProperties as Node).pattern).toBe('^[0-9a-f]{64}$');
    expect(file.additionalProperties).toBe(false);
    expectSameShape(apply, personaApplyParamsSchema);

    const rollback = load('persona-rollback-params.schema.json');
    expect(prop(rollback, 'historyId').pattern).toBe(PERSONA_HISTORY_ID.source);
    expectSameShape(rollback, personaRollbackParamsSchema);

    const request = load('admin-request.schema.json');
    expect(prop(request, 'id').pattern).toBe(ADMIN_REQUEST_ID.source);
    expect(prop(request, 'action').enum).toEqual(adminRequestSchema.shape.action.options);
    expect(prop(request, 'requested_by').const).toBe('owner');
    expect(prop(request, 'status').const).toBe('pending');
    expectSameShape(request, adminRequestSchema);

    const result = load('admin-result.schema.json');
    expect(prop(result, 'status').enum).toEqual(adminResultSchema.shape.status.options);
    expect(prop(result, 'code').enum).toEqual(adminResultSchema.shape.code.options);
    expect(prop(result, 'historyId').pattern).toBe(PERSONA_HISTORY_ID.source);
    expectSameShape(result, adminResultSchema);

    const history = load('persona-history.schema.json');
    expectSameShape(history, personaHistorySchema);
    const version = prop(history, 'versions').items ?? {};
    expect(Object.keys(version.properties ?? {}).sort()).toEqual(
      Object.keys(personaHistorySchema.shape.versions.element.shape).sort(),
    );
  });

  it('accepts the same timestamps as the JSON Schema pattern', () => {
    const pattern = new RegExp(prop(load('admin-request.schema.json'), 'created_at').pattern ?? '');
    const row = (created_at: string) =>
      adminRequestSchema.safeParse({
        id: uuid,
        action: 'persona_apply',
        params: {},
        requested_by: 'owner',
        created_at,
        status: 'pending',
      }).success;
    for (const t of [
      '2026-12-15T10:00:00.000Z',
      '2026-12-15T10:00:00Z',
      '2026-12-15T11:00:00+01:00',
      '2026-12-15 10:00:00Z',
      '2026-12-15T10:00:00',
      '2026-02-30T10:00:00Z',
    ])
      expect(row(t), t).toBe(pattern.test(t));
  });
});

describe('persona_apply params', () => {
  const good = {
    files: [{ name: 'character.md', content: '# Hi\n' }],
    base: { 'rules.yaml': sha },
  };

  it('accepts valid params, new files and a note', () => {
    expect(personaApplyParamsSchema.safeParse(good).success).toBe(true);
    expect(
      personaApplyParamsSchema.safeParse({
        ...good,
        files: [
          { name: 'a.yml', content: '' },
          { name: 'B-2_x.y.yaml', content: 'k: v' },
        ],
        note: 'n'.repeat(200),
      }).success,
    ).toBe(true);
    expect(
      personaApplyParamsSchema.safeParse({
        files: [{ name: 'big.md', content: 'x'.repeat(PERSONA_MAX_FILE_BYTES) }],
        base: {},
      }).success,
    ).toBe(true);
  });

  it.each([
    ['no files', { files: [], base: {} }],
    [
      '21 files',
      {
        files: Array.from({ length: 21 }, (_, i) => ({ name: `f${i}.md`, content: '' })),
        base: {},
      },
    ],
    ['traversal', { files: [{ name: '../etc.md', content: '' }], base: {} }],
    ['sub dir', { files: [{ name: 'sub/x.md', content: '' }], base: {} }],
    ['hidden', { files: [{ name: '.x.md', content: '' }], base: {} }],
    ['wrong ext', { files: [{ name: 'x.txt', content: '' }], base: {} }],
    [
      'too large',
      { files: [{ name: 'x.md', content: 'é'.repeat(PERSONA_MAX_FILE_BYTES / 2 + 1) }], base: {} },
    ],
    ['bad hash', { files: [{ name: 'x.md', content: '' }], base: { 'x.md': 'ABC' } }],
    ['bad base name', { files: [{ name: 'x.md', content: '' }], base: { '../x.md': sha } }],
    ['long note', { ...good, note: 'n'.repeat(201) }],
    ['extra key', { ...good, totpCode: '123456' }],
    ['extra file key', { files: [{ name: 'x.md', content: '', mode: 7 }], base: {} }],
    ['no base', { files: [{ name: 'x.md', content: '' }] }],
  ])('refuses %s', (_label, params) => {
    expect(personaApplyParamsSchema.safeParse(params).success).toBe(false);
  });
});

describe('persona_rollback params', () => {
  it('accepts a history id and base', () => {
    expect(
      personaRollbackParamsSchema.safeParse({ historyId, base: { 'a.md': sha } }).success,
    ).toBe(true);
  });
  it.each(['../20261215T143005Z-1a2b3c', '20261215T143005Z-1A2B3C', '2026-12-15', ''])(
    'refuses history id %j',
    (id) => {
      expect(personaRollbackParamsSchema.safeParse({ historyId: id, base: {} }).success).toBe(
        false,
      );
    },
  );
});

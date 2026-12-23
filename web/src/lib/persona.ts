import { z } from 'zod';

/*
 * yuki-web's admin endpoints (`/admin/...`) and the persona contract rules the editor checks
 * before sending (the server and root check again).
 */

/** A persona file name: top level, Markdown or YAML (yuki-core contract 2.4.0). */
export const PERSONA_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:md|ya?ml)$/;
/** Largest persona file, in UTF-8 bytes. */
export const PERSONA_MAX_FILE_BYTES = 256 * 1024;
/** Most files in one apply. */
export const PERSONA_MAX_FILES = 20;
/** Longest note of an apply. */
export const PERSONA_MAX_NOTE = 200;

/** UTF-8 size of a text. */
export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Why a new file name is not accepted, or null. */
export function fileNameProblem(name: string, existing: readonly string[]): string | null {
  if (name === '') return 'Enter a file name.';
  if (!PERSONA_FILE_NAME.test(name))
    return 'Use letters, digits, ".", "_" or "-", start with a letter or digit, and end in .md, .yaml or .yml (no folders).';
  if (existing.includes(name)) return 'A file with this name already exists.';
  return null;
}

/**
 * Short help for persona files whose role is not obvious from the name. Files not listed here
 * get none.
 */
const PERSONA_FILE_HINTS: Readonly<Record<string, string>> = {
  'blocklist.yaml':
    'Words that never go out in any reply, script or message. Shape: category: [terms]; word* matches the start of a word. Always checked, never shown to her in a prompt; records keep only the category.',
  'stage.yaml':
    'Her avatar’s body language on the talk page (the public web app): a baseline (face, posture, tempo, blinking, gesture rate, mood fade), a look per mood, gesture chances and cooldowns, background behaviors (sleep, reading, writing) with the model’s animation clip for each (clips), and sleep in quiet hours. Every section is optional; what is left out keeps the default.',
  'formats.yaml':
    'Video formats a production picks from when she writes a script: name, description, structure, typical length, do and don’t lines, and an optional target_mix hint.',
};

/** The help line of a persona file, or null when it has none. */
export function personaFileHint(name: string): string | null {
  return PERSONA_FILE_HINTS[name] ?? null;
}

/** The starting content of a new persona file with a known role (neutral examples only). */
const PERSONA_FILE_TEMPLATES: Readonly<Record<string, string>> = {
  'blocklist.yaml': '# category: [terms]; word* matches word starts\nslur: []\nprofanity: []\n',
  'stage.yaml':
    '# Her avatar on the talk page; every section optional (defaults otherwise).\nbaseline:\n  tempo: 1\n  blink_seconds: [2, 6]\n  mood_fade_minutes: 5\nambient:\n  reading: true\n  writing: true\nclips:\n  reading: Reading\n  writing: Writing\nsleep: true\n',
};

/** What a new persona file starts with: a template for known files, else empty. */
export function newPersonaFileContent(name: string): string {
  return PERSONA_FILE_TEMPLATES[name] ?? '';
}

/** `1.2 KiB`. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(1)} MiB`;
}

const personaFileSchema = z.object({
  name: z.string(),
  content: z.string(),
  sha256: z.string(),
  bytes: z.number(),
});
export type PersonaFile = z.infer<typeof personaFileSchema>;

export const livePersonaSchema = z.object({
  files: z.array(personaFileSchema),
  base: z.record(z.string(), z.string()),
  skipped: z.array(z.object({ name: z.string(), reason: z.string() })),
});
export type LivePersona = z.infer<typeof livePersonaSchema>;

export const personaHistorySchema = z.object({
  versions: z.array(
    z.object({
      id: z.string(),
      createdAt: z.string(),
      requestId: z.string(),
      action: z.string(),
      files: z.array(z.object({ name: z.string(), sha256: z.string(), bytes: z.number() })),
    }),
  ),
});
export type PersonaVersion = z.infer<typeof personaHistorySchema>['versions'][number];

export const personaVersionFilesSchema = z.object({
  id: z.string(),
  files: z.array(personaFileSchema),
});

export const adminResultSchema = z.object({
  id: z.string(),
  action: z.string(),
  status: z.enum(['applied', 'refused', 'failed', 'expired', 'running']),
  code: z.string(),
  message: z.string(),
  processedAt: z.string(),
  historyId: z.string().optional(),
  changed: z.array(z.string()).optional(),
  removed: z.array(z.string()).optional(),
  problems: z.array(z.string()).optional(),
  restarted: z.boolean().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  steps: z.array(z.object({ name: z.string(), ok: z.boolean() })).optional(),
  doctor: z.object({ passed: z.number(), failed: z.array(z.string()) }).optional(),
  rolledBack: z.boolean().optional(),
  /** doctor_run: every check root ran, with its detail. */
  checks: z
    .array(
      z.object({
        name: z.string(),
        ok: z.boolean(),
        warn: z.boolean().optional(),
        detail: z.string().optional(),
      }),
    )
    .optional(),
  /** config_apply / config_rollback: the keys that changed (never values). */
  paths: z.array(z.string()).optional(),
  /** config_apply / config_rollback: old keys the new file still uses. */
  deprecations: z.array(z.string()).optional(),
  voicelab: z
    .object({
      turns: z.number().optional(),
      estimate: z
        .object({ calls: z.number(), usd: z.number(), unpriced: z.array(z.string()) })
        .optional(),
      run: z.string().optional(),
      costUsd: z.number().optional(),
    })
    .optional(),
  epoch: z
    .object({
      id: z.string(),
      startedAt: z.string(),
      name: z.string(),
      memories: z.number(),
      shares: z.number(),
      notes: z.number(),
      kept: z.array(z.string()).optional(),
    })
    .optional(),
});
export type AdminResult = z.infer<typeof adminResultSchema>;

export const adminRequestSchema = z.object({
  id: z.string(),
  action: z.string(),
  createdAt: z.string(),
  status: z.enum(['pending', 'applied', 'refused', 'failed', 'expired', 'running']),
  summary: z.object({
    files: z.array(z.string()).optional(),
    note: z.string().optional(),
    historyId: z.string().optional(),
    tag: z.string().optional(),
    span: z.string().optional(),
    variants: z.array(z.string()).optional(),
    name: z.string().optional(),
    epochId: z.string().optional(),
    keys: z.array(z.string()).optional(),
    wholeFile: z.boolean().optional(),
  }),
  result: adminResultSchema.nullable(),
  resultError: z.object({ code: z.string(), message: z.string() }).nullable(),
  hint: z.string().nullable(),
});
export type AdminRequest = z.infer<typeof adminRequestSchema>;

/** Whether a request still waits for root or is running (worth polling). */
export function isOpenRequest(r: AdminRequest): boolean {
  return (r.status === 'pending' && r.resultError === null) || r.status === 'running';
}

export const adminRequestListSchema = z.object({ items: z.array(adminRequestSchema) });

export const createdSchema = z.object({ id: z.string() });

/** A file of the draft that differs from the live set. */
export interface DraftChange {
  name: string;
  /** Live content, or null for a new file. */
  before: string | null;
  after: string;
}

/** The files of `draft` that are new or differ from `live`, by name. */
export function draftChanges(
  live: readonly PersonaFile[],
  draft: Readonly<Record<string, string>>,
): DraftChange[] {
  const byName = new Map(live.map((f) => [f.name, f.content]));
  return Object.keys(draft)
    .sort()
    .flatMap((name) => {
      const after = draft[name] ?? '';
      const before = byName.get(name) ?? null;
      return before === after ? [] : [{ name, before, after }];
    });
}

/** The steps of applying a persona change, as the editor shows them. */
export const APPLY_STEPS = ['Edit', 'Review diff', 'Confirm code', 'Applied'] as const;

/**
 * Which apply step the editor is on (0–3): editing, reviewing the diff, the step-up dialog open
 * or the request on its way, and applied. A refused or failed request goes back to the review.
 */
export function applyStage(input: {
  changes: number;
  reviewing: boolean;
  dialogOpen: boolean;
  request: Pick<AdminRequest, 'status'> | null | undefined;
  /** Whether a request was filed (its first read may not be back yet). */
  filed: boolean;
}): number {
  const r = input.request;
  if (input.filed && r?.status === 'applied') return 3;
  if (input.dialogOpen) return 2;
  if (
    input.filed &&
    (r === null || r === undefined || r.status === 'pending' || r.status === 'running')
  )
    return 2;
  if (input.changes > 0 && input.reviewing) return 1;
  return 0;
}

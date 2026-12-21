import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConfigDetails, RequestOutcome } from '../src/components/admin-requests';
import { boundsText, FieldRow, SettingsForm } from '../src/components/settings-form';
import { ApiError } from '../src/lib/api';
import type { AdminRequest, AdminResult } from '../src/lib/persona';
import { requestBanner } from '../src/lib/step-up';
import {
  buildChanges,
  configViewSchema,
  cronPreview,
  differsFromDefault,
  filterFields,
  flattenSchema,
  groupSections,
  isFieldChanged,
  isReadOnlyKey,
  matchesSearch,
  parseFieldInput,
  type ConfigField,
  type ConfigView,
} from '../src/lib/settings';
import { ConfigProblems, ConfigUnavailable, ReviewTable } from '../src/pages/settings';

const READ_ONLY = [
  'paths.*',
  'observability.api.host',
  'observability.api.port',
  'observability.api.token_env',
  'web.*',
  'owner.person_id',
  '*_env',
];

/** A small config schema in the shape the core sends (zod's JSON Schema, input side). */
const SCHEMA = {
  type: 'object',
  properties: {
    timezone: { type: 'string' },
    owner: {
      type: 'object',
      properties: {
        person_id: { type: 'string' },
        display_name: { type: 'string', minLength: 1 },
      },
      required: ['person_id', 'display_name'],
      additionalProperties: false,
    },
    discord: {
      type: 'object',
      properties: {
        enabled: { default: true, type: 'boolean' },
        token_env: { type: 'string' },
        channels: { default: [], type: 'array', items: { type: 'object' } },
        alerts_channel_id: { type: 'string' },
      },
      required: ['token_env'],
      additionalProperties: false,
    },
    llm: {
      type: 'object',
      properties: {
        roles: {
          type: 'object',
          properties: {
            chat: {
              type: 'object',
              properties: {
                temperature: { default: 0.95, type: 'number', minimum: 0, maximum: 2 },
                top_p: {
                  default: null,
                  anyOf: [{ type: 'number', exclusiveMinimum: 0, maximum: 1 }, { type: 'null' }],
                },
              },
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
        capabilities: {
          default: {},
          type: 'object',
          propertyNames: { type: 'string' },
          additionalProperties: { type: 'object' },
        },
        budget: {
          type: 'object',
          properties: {
            daily_usd: { type: 'number', exclusiveMinimum: 0 },
            on_exceeded: {
              default: 'downgrade',
              type: 'string',
              enum: ['downgrade', 'pause_slow_loop', 'stop'],
            },
          },
          required: ['daily_usd'],
          additionalProperties: false,
        },
      },
      required: ['roles', 'budget'],
      additionalProperties: false,
    },
    orchestrator: {
      type: 'object',
      properties: {
        max_concurrent_lanes: {
          default: 3,
          type: 'integer',
          exclusiveMinimum: 0,
          maximum: 9007199254740991,
        },
        quiet_hours: {
          type: 'object',
          properties: { start: { type: 'string' }, end: { type: 'string' } },
          required: ['start', 'end'],
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
    slowloop: {
      type: 'object',
      properties: {
        backup: {
          type: 'object',
          properties: {
            cron: { type: 'string' },
            targets: { default: [], type: 'array', items: { type: 'object' } },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
    web: {
      type: 'object',
      properties: { port: { default: 8790, type: 'integer', minimum: 1, maximum: 65535 } },
      additionalProperties: false,
    },
  },
  required: ['timezone', 'owner', 'discord', 'llm'],
  additionalProperties: false,
};

const CONFIG = {
  timezone: 'Europe/Berlin',
  owner: { person_id: 'discord:1001', display_name: 'Morgan' },
  discord: { enabled: true, token_env: 'DISCORD_TOKEN', channels: [{ id: '2002' }] },
  llm: {
    roles: { chat: { temperature: 0.95, top_p: null } },
    capabilities: {},
    budget: { daily_usd: 1.5, on_exceeded: 'stop' },
  },
  orchestrator: { max_concurrent_lanes: 3 },
  slowloop: {
    backup: { cron: '30 3 * * *', targets: [{ name: 'offsite', password_env: 'RESTIC_PASSWORD' }] },
  },
  web: { port: 8790 },
};

const VIEW: ConfigView = configViewSchema.parse({
  file: '/etc/yuki/config.yaml',
  text: 'timezone: Europe/Berlin\n',
  base: 'c'.repeat(64),
  config: CONFIG,
  problems: [],
  deprecations: [],
  schema: SCHEMA,
  descriptions: {
    timezone: 'IANA time zone for every local notion.',
    discord: 'Discord text front.',
    'llm.budget.daily_usd': 'Daily spend limit in USD.',
    'orchestrator.quiet_hours.start': 'Quiet hours start (local time).',
  },
  readOnly: READ_ONLY,
  env: [
    { key: 'discord.token_env', name: 'DISCORD_TOKEN', set: true },
    { key: 'slowloop.backup.targets[0].password_env', name: 'RESTIC_PASSWORD', set: false },
  ],
  somethingNewer: true,
});

const FIELDS = flattenSchema(VIEW);
const field = (key: string): ConfigField => {
  const f = FIELDS.find((x) => x.key === key);
  if (f === undefined) throw new Error(`no field ${key}`);
  return f;
};

describe('the config view', () => {
  it('parses the core document and ignores fields it does not know', () => {
    expect(VIEW.file).toBe('/etc/yuki/config.yaml');
    expect('somethingNewer' in VIEW).toBe(false);
  });
});

describe('flattening the schema into form fields', () => {
  it('walks into objects with fixed keys and keeps arrays and maps as one JSON field', () => {
    expect(FIELDS.map((f) => f.key)).toEqual([
      'timezone',
      'owner.person_id',
      'owner.display_name',
      'discord.enabled',
      'discord.token_env',
      'discord.channels',
      'discord.alerts_channel_id',
      'llm.roles.chat.temperature',
      'llm.roles.chat.top_p',
      'llm.capabilities',
      'llm.budget.daily_usd',
      'llm.budget.on_exceeded',
      'orchestrator.max_concurrent_lanes',
      'orchestrator.quiet_hours.start',
      'orchestrator.quiet_hours.end',
      'slowloop.backup.cron',
      'slowloop.backup.targets',
      'web.port',
    ]);
    expect(field('discord.channels').kind).toBe('json');
    expect(field('llm.capabilities').kind).toBe('json');
    expect(field('slowloop.backup.targets').kind).toBe('json');
  });

  it('reads the type, bounds, default, nullability and description', () => {
    expect(field('discord.enabled')).toMatchObject({
      kind: 'boolean',
      hasDefault: true,
      defaultValue: true,
      section: 'discord',
    });
    expect(field('llm.budget.on_exceeded')).toMatchObject({
      kind: 'enum',
      options: ['downgrade', 'pause_slow_loop', 'stop'],
      defaultValue: 'downgrade',
    });
    expect(field('llm.roles.chat.temperature')).toMatchObject({ kind: 'number', min: 0, max: 2 });
    expect(field('llm.roles.chat.top_p')).toMatchObject({
      kind: 'number',
      nullable: true,
      min: 0,
      minExclusive: true,
      max: 1,
      hasDefault: true,
      defaultValue: null,
    });
    // zod's integer bounds (±2^53−1) are not shown.
    const lanes = field('orchestrator.max_concurrent_lanes');
    expect(lanes).toMatchObject({ kind: 'integer', min: 0, minExclusive: true });
    expect(lanes.max).toBeUndefined();
    expect(field('llm.budget.daily_usd').description).toBe('Daily spend limit in USD.');
    expect(field('llm.budget.daily_usd').optional).toBe(false);
    expect(field('discord.alerts_channel_id').optional).toBe(true);
    expect(field('timezone').section).toBe('general');
    expect(field('owner.display_name').section).toBe('general');
  });

  it('groups sections with General first and the section descriptions', () => {
    const sections = groupSections(FIELDS, VIEW.descriptions);
    expect(sections.map((s) => s.title)).toEqual([
      'General',
      'discord',
      'llm',
      'orchestrator',
      'slowloop',
      'web',
    ]);
    expect(sections[1]?.description).toBe('Discord text front.');
  });
});

describe('read-only keys', () => {
  it('matches the core patterns, *_env at any depth included', () => {
    expect(isReadOnlyKey(['paths', 'data_dir'], READ_ONLY)).toBe(true);
    expect(isReadOnlyKey(['paths'], READ_ONLY)).toBe(false);
    expect(isReadOnlyKey(['web', 'port'], READ_ONLY)).toBe(true);
    expect(isReadOnlyKey(['observability', 'api', 'port'], READ_ONLY)).toBe(true);
    expect(isReadOnlyKey(['observability', 'api', 'enabled'], READ_ONLY)).toBe(false);
    expect(isReadOnlyKey(['owner', 'person_id'], READ_ONLY)).toBe(true);
    expect(isReadOnlyKey(['owner', 'display_name'], READ_ONLY)).toBe(false);
    expect(isReadOnlyKey(['discord', 'token_env'], READ_ONLY)).toBe(true);
    expect(isReadOnlyKey(['tools', 'web_search', 'api_key_env'], READ_ONLY)).toBe(true);
    expect(isReadOnlyKey(['llm', 'environment'], READ_ONLY)).toBe(false);
    expect(field('discord.token_env')).toMatchObject({ readOnly: true, envKey: true });
    expect(field('web.port').readOnly).toBe(true);
    expect(field('discord.enabled').readOnly).toBe(false);
  });
});

describe('reading inputs and building the changes', () => {
  it('types numbers as numbers and booleans as booleans, within the bounds', () => {
    expect(parseFieldInput(field('llm.budget.daily_usd'), '2.5')).toEqual({
      ok: true,
      remove: false,
      value: 2.5,
    });
    expect(parseFieldInput(field('llm.budget.daily_usd'), '0')).toMatchObject({ ok: false });
    expect(parseFieldInput(field('orchestrator.max_concurrent_lanes'), '2.5')).toEqual({
      ok: false,
      problem: 'must be a whole number',
    });
    expect(parseFieldInput(field('llm.roles.chat.temperature'), '3')).toEqual({
      ok: false,
      problem: 'must be at most 2',
    });
    expect(parseFieldInput(field('llm.roles.chat.temperature'), 'abc')).toMatchObject({
      ok: false,
    });
    expect(parseFieldInput(field('discord.enabled'), false)).toEqual({
      ok: true,
      remove: false,
      value: false,
    });
    expect(parseFieldInput(field('llm.roles.chat.top_p'), '')).toEqual({
      ok: true,
      remove: false,
      value: null,
    });
    expect(parseFieldInput(field('discord.alerts_channel_id'), ' ')).toEqual({
      ok: true,
      remove: true,
    });
    expect(parseFieldInput(field('llm.budget.daily_usd'), '')).toMatchObject({ ok: false });
    expect(parseFieldInput(field('llm.budget.on_exceeded'), 'maybe')).toMatchObject({ ok: false });
  });

  it('builds typed changes for the edited keys only, with review lines', () => {
    const draft = {
      'llm.budget.daily_usd': '2.5',
      'discord.enabled': false,
      'llm.budget.on_exceeded': 'stop', // the same as live: no change
      timezone: 'UTC',
      'web.port': '9000', // read-only: never sent
    };
    const r = buildChanges(FIELDS, draft, CONFIG);
    expect(r.changes).toEqual([
      { path: ['timezone'], value: 'UTC' },
      { path: ['discord', 'enabled'], value: false },
      { path: ['llm', 'budget', 'daily_usd'], value: 2.5 },
    ]);
    expect(r.problems).toEqual([]);
    expect(r.lines).toContainEqual({
      key: 'llm.budget.daily_usd',
      before: '1.5',
      after: '2.5',
      problem: null,
    });
  });

  it('lists invalid inputs as problems and sends nothing for them', () => {
    const r = buildChanges(FIELDS, { 'llm.roles.chat.temperature': '9' }, CONFIG);
    expect(r.changes).toEqual([]);
    expect(r.problems).toEqual(['llm.roles.chat.temperature: must be at most 2']);
  });

  it('adds a key under an object that is not in the file yet', () => {
    const r = buildChanges(FIELDS, { 'orchestrator.quiet_hours.start': '23:00' }, CONFIG);
    expect(r.changes).toEqual([{ path: ['orchestrator', 'quiet_hours', 'start'], value: '23:00' }]);
    expect(r.lines[0]?.before).toBe('(not set)');
  });
});

describe('the changed filter and the search', () => {
  it('marks a field changed only when its input differs from the loaded value', () => {
    expect(
      isFieldChanged(field('llm.budget.daily_usd'), { 'llm.budget.daily_usd': '1.5' }, CONFIG),
    ).toBe(false);
    expect(
      isFieldChanged(field('llm.budget.daily_usd'), { 'llm.budget.daily_usd': '2' }, CONFIG),
    ).toBe(true);
    expect(isFieldChanged(field('llm.budget.daily_usd'), {}, CONFIG)).toBe(false);
  });

  it('finds keys by path and by meaning, every word', () => {
    expect(matchesSearch(field('llm.budget.daily_usd'), 'budget')).toBe(true);
    expect(matchesSearch(field('llm.budget.daily_usd'), 'SPEND usd')).toBe(true);
    expect(matchesSearch(field('orchestrator.quiet_hours.start'), 'quiet')).toBe(true);
    expect(matchesSearch(field('timezone'), 'budget')).toBe(false);
    const quiet = filterFields(FIELDS, {
      query: 'quiet',
      filter: 'all',
      draft: {},
      config: CONFIG,
    });
    expect(quiet.map((f) => f.key)).toEqual([
      'orchestrator.quiet_hours.start',
      'orchestrator.quiet_hours.end',
    ]);
  });

  it('shows only edited keys, or only keys that differ from their default', () => {
    const edited = filterFields(FIELDS, {
      query: '',
      filter: 'changed',
      draft: { timezone: 'UTC', 'discord.enabled': true },
      config: CONFIG,
    });
    expect(edited.map((f) => f.key)).toEqual(['timezone']);
    const nonDefault = filterFields(FIELDS, {
      query: '',
      filter: 'non_default',
      draft: {},
      config: CONFIG,
    });
    expect(nonDefault.map((f) => f.key)).toContain('llm.budget.on_exceeded');
    expect(nonDefault.map((f) => f.key)).toContain('discord.channels');
    expect(nonDefault.map((f) => f.key)).not.toContain('discord.enabled');
    expect(differsFromDefault(field('timezone'), CONFIG)).toBe(false);
  });
});

describe('cron preview', () => {
  it('reads the common forms and leaves the rest alone', () => {
    expect(cronPreview('30 3 * * *')).toBe('every day at 03:30');
    expect(cronPreview('40 4 * * 0')).toBe('every Sunday at 04:40');
    expect(cronPreview('10 5 1 * *')).toBe('on day 1 of every month at 05:10');
    expect(cronPreview('*/15 * * * *')).toBe('every 15 minutes');
    expect(cronPreview('5 * * * *')).toBe('every hour at :05');
    expect(cronPreview('0 */2 * * *')).toBe('every 2 hours at :00');
    expect(cronPreview('0 3 * 1 *')).toBeNull();
    expect(cronPreview('nonsense')).toBeNull();
  });
});

describe('rendering', () => {
  it('renders the form with sections, descriptions, defaults and the env badges, never a value of a variable', () => {
    const html = renderToStaticMarkup(
      <SettingsForm
        view={VIEW}
        config={CONFIG}
        fields={FIELDS}
        draft={{ 'llm.budget.daily_usd': '2' }}
        onChange={() => undefined}
        onRevert={() => undefined}
        locked={false}
      />,
    );
    expect(html).toContain('General');
    expect(html).toContain('Discord text front.');
    expect(html).toContain('IANA time zone for every local notion.');
    expect(html).toContain('default: downgrade');
    expect(html).toContain('DISCORD_TOKEN');
    expect(html).toContain('RESTIC_PASSWORD');
    expect(html).toContain('missing');
    expect(html).toContain('change on the server');
    expect(html).toContain('Edit these in the YAML tab.');
    expect(html).toContain('every day at 03:30');
    expect(html).toContain('1 edited');
  });

  it('disables read-only keys and marks an edited one', () => {
    const port = renderToStaticMarkup(
      <FieldRow
        field={field('web.port')}
        view={VIEW}
        config={CONFIG}
        draft={{}}
        onChange={() => undefined}
        onRevert={() => undefined}
        locked={false}
      />,
    );
    expect(port).toContain('disabled');
    expect(port).toContain('change on the server');
    const budget = renderToStaticMarkup(
      <FieldRow
        field={field('llm.budget.daily_usd')}
        view={VIEW}
        config={CONFIG}
        draft={{ 'llm.budget.daily_usd': '0' }}
        onChange={() => undefined}
        onRevert={() => undefined}
        locked={false}
      />,
    );
    expect(budget).toContain('data-changed="true"');
    expect(budget).toContain('must be more than 0');
    expect(budget).toContain('Undo edit');
  });

  it('shows the bounds in words', () => {
    expect(boundsText({ min: 0, max: 2 })).toBe('0 – 2');
    expect(boundsText({ min: 0, minExclusive: true })).toBe('more than 0');
  });

  it('shows why the live file does not load and the old keys', () => {
    const html = renderToStaticMarkup(
      <ConfigProblems
        view={{ problems: ['llm.budget.daily_usd: Required'], deprecations: ['mind.inner_state'] }}
      />,
    );
    expect(html).toContain('The live file does not load');
    expect(html).toContain('llm.budget.daily_usd: Required');
    expect(html).toContain('Old keys still in use');
  });

  it('says what to update on a core without the route', () => {
    expect(
      renderToStaticMarkup(<ConfigUnavailable error={new ApiError(404, 'not_found', 'x')} />),
    ).toContain('Update yuki-core');
    expect(
      renderToStaticMarkup(<ConfigUnavailable error={new ApiError(503, 'unavailable', 'x')} />),
    ).toContain('was not started with its config file');
  });

  it('renders the review as text', () => {
    const html = renderToStaticMarkup(
      <ReviewTable
        lines={[
          { key: 'timezone', before: '"Europe/Berlin"', after: '"<b>UTC</b>"', problem: null },
        ]}
      />,
    );
    expect(html).toContain('&quot;&lt;b&gt;UTC&lt;/b&gt;&quot;');
  });
});

const RESULT: AdminResult = {
  id: 'r1',
  action: 'config_apply',
  status: 'applied',
  code: 'ok',
  message: 'config applied; the daemon restarted',
  processedAt: '2026-12-21T07:10:12.000Z',
  historyId: '20261221T071000Z-1a2b3c',
  paths: ['llm.budget.daily_usd'],
  restarted: true,
};

const request = (result: AdminResult): AdminRequest => ({
  id: 'r1',
  action: 'config_apply',
  createdAt: '2026-12-21T07:10:00.000Z',
  status: result.status,
  summary: { keys: ['llm.budget.daily_usd'] },
  result,
  resultError: null,
  hint: null,
});

describe('the config request outcome', () => {
  it('shows the changed keys, the saved version and the restart', () => {
    const html = renderToStaticMarkup(<ConfigDetails result={RESULT} />);
    expect(html).toContain('llm.budget.daily_usd');
    expect(html).toContain('20261221T071000Z-1a2b3c');
    expect(html).toContain('running on the new config');
  });

  it('warns clearly when the previous config was restored', () => {
    const rolled: AdminResult = {
      ...RESULT,
      status: 'failed',
      code: 'rolled_back',
      message: 'the daemon did not come back within 60 s',
      rolledBack: true,
    };
    const html = renderToStaticMarkup(<RequestOutcome request={request(rolled)} />);
    expect(html).toContain('The previous config is back.');
    expect(html).toContain('did not come back on the new config');
    expect(requestBanner(request(rolled))).toMatchObject({
      tone: 'warn',
      title: 'Failed and rolled back',
    });
  });

  it('lists the problems of a refused change under a heading', () => {
    for (const [code, heading] of [
      ['invalid_config', 'does not load'],
      ['read_only_key', 'only be changed on the server'],
      ['secret_value', 'secrets belong in /etc/yuki/env'],
    ] as const) {
      const html = renderToStaticMarkup(
        <RequestOutcome
          request={request({
            ...RESULT,
            status: 'refused',
            code,
            message: 'refused',
            problems: ['web.port'],
          })}
        />,
      );
      expect(html).toContain(heading);
      expect(html).toContain('web.port');
    }
  });

  it('names the waiting step of a config request', () => {
    expect(requestBanner({ ...request(RESULT), status: 'pending', result: null }).detail).toBe(
      'applying the config and restarting',
    );
  });
});

describe('the DM policy and the content filter profiles', () => {
  /** The two blocks as the core's schema sends them (zod's JSON Schema, input side). */
  const SNOWFLAKE = { type: 'string', pattern: '^\\d{5,25}$' };
  const LINES = {
    minItems: 1,
    maxItems: 20,
    type: 'array',
    items: { type: 'string', minLength: 1, maxLength: 300 },
  };
  const PROFILES_DEFAULT = {
    discord_dm: { topics: false, platform_rules: [], on_hit: 'rewrite' },
    discord_channel: { topics: true, platform_rules: [], on_hit: 'rewrite' },
  };
  const schema = {
    type: 'object',
    properties: {
      discord: {
        type: 'object',
        properties: {
          token_env: { type: 'string' },
          dm: {
            default: {},
            type: 'object',
            properties: {
              allowed: {
                default: 'owner_only',
                type: 'string',
                enum: ['owner_only', 'allowlist', 'everyone'],
              },
              allowlist: { default: [], type: 'array', items: SNOWFLAKE },
              redirect_channel_id: SNOWFLAKE,
              redirect_lines: { default: ['Find me on the server instead.'], ...LINES },
            },
            additionalProperties: false,
          },
        },
        required: ['token_env'],
        additionalProperties: false,
      },
      content_filter: {
        default: {},
        type: 'object',
        properties: {
          blocklist_file: { type: 'string', minLength: 1 },
          deflections: { default: ["Let's talk about something else."], ...LINES },
          profiles: {
            default: PROFILES_DEFAULT,
            type: 'object',
            propertyNames: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,40}$' },
            additionalProperties: {
              type: 'object',
              properties: {
                topics: { default: true, type: 'boolean' },
                platform_rules: { default: [], type: 'array', items: { type: 'string' } },
                on_hit: {
                  default: 'rewrite',
                  type: 'string',
                  enum: ['rewrite', 'deflect', 'hold', 'log'],
                },
              },
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    },
    required: ['discord'],
    additionalProperties: false,
  };
  const config = {
    discord: {
      token_env: 'DISCORD_TOKEN',
      dm: { allowed: 'allowlist', allowlist: ['20020020'], redirect_lines: ['See you there!'] },
    },
    content_filter: {
      profiles: { video: { topics: true, platform_rules: ['minors'], on_hit: 'hold' } },
    },
  };
  const view: ConfigView = configViewSchema.parse({
    file: '/etc/yuki/config.yaml',
    text: '',
    base: 'c'.repeat(64),
    config,
    problems: [],
    deprecations: ['discord.allowed_users'],
    schema,
    descriptions: {},
    readOnly: READ_ONLY,
    env: [],
  });
  const fields = flattenSchema(view);
  const f = (key: string): ConfigField => {
    const found = fields.find((x) => x.key === key);
    if (found === undefined) throw new Error(`no field ${key}`);
    return found;
  };

  it('walks into discord.dm and keeps the lists and the profiles map as JSON fields', () => {
    expect(fields.map((x) => [x.key, x.kind])).toEqual([
      ['discord.token_env', 'string'],
      ['discord.dm.allowed', 'enum'],
      ['discord.dm.allowlist', 'json'],
      ['discord.dm.redirect_channel_id', 'string'],
      ['discord.dm.redirect_lines', 'json'],
      ['content_filter.blocklist_file', 'string'],
      ['content_filter.deflections', 'json'],
      ['content_filter.profiles', 'json'],
    ]);
    expect(f('discord.dm.allowed')).toMatchObject({
      options: ['owner_only', 'allowlist', 'everyone'],
      defaultValue: 'owner_only',
      section: 'discord',
    });
    expect(f('discord.dm.redirect_channel_id').optional).toBe(true);
    expect(f('content_filter.blocklist_file').optional).toBe(true);
    expect(f('content_filter.profiles')).toMatchObject({
      section: 'content_filter',
      defaultValue: PROFILES_DEFAULT,
    });
  });

  it('edits the DM policy and never sends the profiles map from the form', () => {
    const r = buildChanges(
      fields,
      { 'discord.dm.allowed': 'everyone', 'discord.dm.redirect_channel_id': '30030030' },
      config,
    );
    expect(r.changes).toEqual([
      { path: ['discord', 'dm', 'allowed'], value: 'everyone' },
      { path: ['discord', 'dm', 'redirect_channel_id'], value: '30030030' },
    ]);
    expect(r.problems).toEqual([]);
  });

  it('shows the profiles read-only with their value, pointing to the YAML tab', () => {
    const html = renderToStaticMarkup(
      <FieldRow
        field={f('content_filter.profiles')}
        view={view}
        config={config}
        draft={{}}
        onChange={() => undefined}
        onRevert={() => undefined}
        locked={false}
      />,
    );
    expect(html).toContain('Edit these in the YAML tab.');
    expect(html).toContain('platform_rules');
    expect(html).toContain('hold');
    const form = renderToStaticMarkup(
      <SettingsForm
        view={view}
        config={config}
        fields={fields}
        draft={{}}
        onChange={() => undefined}
        onRevert={() => undefined}
        locked={false}
      />,
    );
    expect(form).toContain('content_filter');
    expect(form).toContain('owner_only');
    expect(
      renderToStaticMarkup(
        <ConfigProblems view={{ problems: [], deprecations: view.deprecations }} />,
      ),
    ).toContain('discord.allowed_users');
  });
});

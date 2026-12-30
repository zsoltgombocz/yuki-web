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
  listDraftOf,
  listText,
  matchesSearch,
  orderedItems,
  parseFieldInput,
  ruleProblems,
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
  'llm.base_url',
  'slowloop.backup.targets.*.repository',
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
    expect(isReadOnlyKey(['llm', 'base_url'], READ_ONLY)).toBe(true);
    expect(isReadOnlyKey(['slowloop', 'backup', 'targets', '0', 'repository'], READ_ONLY)).toBe(
      true,
    );
    expect(isReadOnlyKey(['slowloop', 'backup', 'targets', '0', 'name'], READ_ONLY)).toBe(false);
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
    // Password managers keep out of config fields (a code once landed in the timeouts).
    const fields = html.match(/<(input|textarea)[^>]*>/g) ?? [];
    const editable = fields.filter(
      (f) =>
        !f.includes('type="checkbox"') && !f.includes('type="search"') && !f.includes('disabled'),
    );
    expect(editable.length).toBeGreaterThan(0);
    for (const f of editable) expect(f).toContain('data-protonpass-ignore="true"');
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
    // Each key shows what is live now (−) and what the edit makes it (+).
    expect(html).toContain('data-op="del"');
    expect(html).toContain('data-op="add"');
    expect(html.indexOf('Europe/Berlin')).toBeLessThan(html.indexOf('UTC'));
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

  it('walks into discord.dm, makes its lists one-per-line fields and keeps the profiles map as JSON', () => {
    expect(fields.map((x) => [x.key, x.kind])).toEqual([
      ['discord.token_env', 'string'],
      ['discord.dm.allowed', 'enum'],
      ['discord.dm.allowlist', 'list'],
      ['discord.dm.redirect_channel_id', 'string'],
      ['discord.dm.redirect_lines', 'list'],
      ['content_filter.blocklist_file', 'string'],
      ['content_filter.deflections', 'list'],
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

describe('the DM lists, presence, the meaning check and the channels', () => {
  /** The blocks as the core's schema sends them (zod's JSON Schema, input side). */
  const SNOWFLAKE = { type: 'string', pattern: '^\\d{5,25}$' };
  const PERSON = { type: 'string', pattern: '^[a-z]+:[^\\s:]+$' };
  const int = (def: number, lo: number, hi: number, exclusive = false) => ({
    default: def,
    type: 'integer',
    ...(exclusive ? { exclusiveMinimum: lo } : { minimum: lo }),
    maximum: hi,
  });
  const CHANNEL = {
    type: 'object',
    properties: {
      id: SNOWFLAKE,
      name: { type: 'string', minLength: 1, maxLength: 60 },
      visibility: { default: 'public', type: 'string', enum: ['public', 'private'] },
      audience: { type: 'array', items: PERSON },
      require_mention: { default: true, type: 'boolean' },
      conversation: {
        default: {},
        type: 'object',
        properties: {
          mode: { default: 'addressed', type: 'string', enum: ['addressed', 'group'] },
          aliases: {
            default: [],
            maxItems: 10,
            type: 'array',
            items: { type: 'string', minLength: 2, maxLength: 40 },
          },
          active_window_minutes: int(15, 0, 240, true),
          min_gap_seconds: int(45, 0, 3600),
          max_turns_per_10min: int(4, 0, 30, true),
          lull_after_seconds: int(120, 0, 3600),
          fairness_last_turns: int(3, 0, 10, true),
        },
        additionalProperties: false,
      },
      proactive: {
        default: {},
        type: 'object',
        properties: {
          enabled: { default: false, type: 'boolean' },
          after_silence_minutes: int(120, 0, 10080, true),
          min_gap_minutes: int(180, 0, 10080),
          max_per_day: int(3, 0, 48),
          probability: { default: 0.3, type: 'number', minimum: 0, maximum: 1 },
          continuation_after_minutes: {
            default: 45,
            anyOf: [{ type: 'integer', exclusiveMinimum: 0, maximum: 1440 }, { type: 'null' }],
          },
        },
        additionalProperties: false,
      },
      persona_mode: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,30}$' },
    },
    required: ['id'],
    additionalProperties: false,
  };
  const schema = {
    type: 'object',
    properties: {
      discord: {
        type: 'object',
        properties: {
          enabled: { default: true, type: 'boolean' },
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
              redirect_lines: {
                default: ["I don't chat in DMs, sorry! Find me on the server instead."],
                minItems: 1,
                maxItems: 20,
                type: 'array',
                items: { type: 'string', minLength: 1, maxLength: 300 },
              },
            },
            additionalProperties: false,
          },
          channels: { default: [], type: 'array', items: CHANNEL },
          presence: {
            default: {},
            type: 'object',
            properties: {
              enabled: { default: false, type: 'boolean' },
              remember: {
                default: {},
                type: 'object',
                properties: {
                  enabled: { default: true, type: 'boolean' },
                  min_messages: int(20, 0, 9007199254740991),
                  keep_days: int(30, 0, 365, true),
                  fact_after_days: int(3, 0, 30, true),
                },
                additionalProperties: false,
              },
            },
            additionalProperties: false,
          },
        },
        required: ['token_env'],
        additionalProperties: false,
      },
      output_guard: {
        default: {},
        type: 'object',
        properties: {
          ngram: { default: true, type: 'boolean' },
          semantic: {
            default: {},
            type: 'object',
            properties: {
              enabled: { default: true, type: 'boolean' },
              threshold: { default: 0.82, type: 'number', minimum: 0.5, maximum: 1 },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
      slowloop: {
        type: 'object',
        properties: {
          targets: {
            default: [],
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, password_env: { type: 'string' } },
              required: ['name'],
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
  const conversation = {
    mode: 'addressed',
    aliases: [],
    active_window_minutes: 15,
    min_gap_seconds: 45,
    max_turns_per_10min: 4,
    lull_after_seconds: 120,
    fairness_last_turns: 3,
  };
  const proactive = {
    enabled: false,
    after_silence_minutes: 120,
    min_gap_minutes: 180,
    max_per_day: 3,
    probability: 0.3,
    continuation_after_minutes: 45,
  };
  /** The parsed config with defaults, as the core sends it. */
  const config = {
    discord: {
      enabled: true,
      token_env: 'DISCORD_TOKEN',
      dm: {
        allowed: 'allowlist',
        allowlist: ['1000000000000000021'],
        redirect_lines: ['See you on the server!'],
      },
      channels: [
        {
          id: '1000000000000000011',
          name: 'general',
          visibility: 'public',
          require_mention: true,
          conversation,
          proactive,
        },
        {
          id: '1000000000000000012',
          name: 'inner-circle',
          visibility: 'private',
          audience: ['discord:1000000000000000021', 'discord:1000000000000000022'],
          require_mention: false,
          conversation: { ...conversation, mode: 'group', aliases: ['yu'] },
          proactive,
        },
      ],
      presence: {
        enabled: false,
        remember: { enabled: true, min_messages: 20, keep_days: 30, fact_after_days: 3 },
      },
    },
    output_guard: { ngram: true, semantic: { enabled: true, threshold: 0.82 } },
    slowloop: { targets: [] },
  };
  const view: ConfigView = configViewSchema.parse({
    file: '/etc/yuki/config.yaml',
    text: '',
    base: 'c'.repeat(64),
    config,
    problems: [],
    deprecations: [],
    schema,
    descriptions: {
      'discord.channels': 'Channels she reads and answers in.',
      'discord.channels.conversation.mode': 'addressed | group',
      'discord.channels.proactive.enabled':
        'Whether she may start a conversation here on her own (off by default).',
    },
    readOnly: READ_ONLY,
    env: [],
  });
  const fields = flattenSchema(view);
  const f = (key: string): ConfigField => {
    const found = fields.find((x) => x.key === key);
    if (found === undefined) throw new Error(`no field ${key}`);
    return found;
  };
  const channels = f('discord.channels');
  const item = (key: string): ConfigField => {
    const found = channels.itemFields?.find((x) => x.key === key);
    if (found === undefined) throw new Error(`no entry field ${key}`);
    return found;
  };
  const keep = (origin: number, values: Record<string, string | boolean> = {}) => ({
    origin,
    values,
  });
  const added = (values: Record<string, string | boolean>) => ({ origin: null, values });

  it('makes presence and the meaning check plain fields with their bounds', () => {
    expect(fields.map((x) => [x.key, x.kind])).toEqual([
      ['discord.enabled', 'boolean'],
      ['discord.token_env', 'string'],
      ['discord.dm.allowed', 'enum'],
      ['discord.dm.allowlist', 'list'],
      ['discord.dm.redirect_channel_id', 'string'],
      ['discord.dm.redirect_lines', 'list'],
      ['discord.channels', 'objects'],
      ['discord.presence.enabled', 'boolean'],
      ['discord.presence.remember.enabled', 'boolean'],
      ['discord.presence.remember.min_messages', 'integer'],
      ['discord.presence.remember.keep_days', 'integer'],
      ['discord.presence.remember.fact_after_days', 'integer'],
      ['output_guard.ngram', 'boolean'],
      ['output_guard.semantic.enabled', 'boolean'],
      ['output_guard.semantic.threshold', 'number'],
      // An entry that names an environment variable stays JSON (secrets stay on the server).
      ['slowloop.targets', 'json'],
    ]);
    expect(f('output_guard.semantic.threshold')).toMatchObject({ min: 0.5, max: 1 });
    expect(f('discord.presence.remember.keep_days')).toMatchObject({
      min: 0,
      minExclusive: true,
      max: 365,
    });
    const r = buildChanges(
      fields,
      {
        'output_guard.semantic.threshold': '0.9',
        'discord.presence.enabled': true,
        'discord.presence.remember.keep_days': '14',
      },
      config,
    );
    expect(r.changes).toEqual([
      { path: ['discord', 'presence', 'enabled'], value: true },
      { path: ['discord', 'presence', 'remember', 'keep_days'], value: 14 },
      { path: ['output_guard', 'semantic', 'threshold'], value: 0.9 },
    ]);
    expect(parseFieldInput(f('output_guard.semantic.threshold'), '0.4')).toEqual({
      ok: false,
      problem: 'must be at least 0.5',
    });
  });

  it('edits the DM allowlist and redirect lines one per line, sent as the whole list', () => {
    expect(f('discord.dm.allowlist')).toMatchObject({ item: { pattern: '^\\d{5,25}$' } });
    expect(f('discord.dm.redirect_lines')).toMatchObject({
      minItems: 1,
      maxItems: 20,
      item: { minLength: 1, maxLength: 300 },
    });
    const r = buildChanges(
      fields,
      {
        'discord.dm.allowlist': '1000000000000000021\n\n  1000000000000000022  \n',
        'discord.dm.redirect_lines': 'See you on the server!\nCome say hi in #general.',
      },
      config,
    );
    expect(r.problems).toEqual([]);
    expect(r.changes).toEqual([
      {
        path: ['discord', 'dm', 'allowlist'],
        value: ['1000000000000000021', '1000000000000000022'],
      },
      {
        path: ['discord', 'dm', 'redirect_lines'],
        value: ['See you on the server!', 'Come say hi in #general.'],
      },
    ]);
    // The same lines as loaded are no change.
    expect(
      isFieldChanged(
        f('discord.dm.allowlist'),
        { 'discord.dm.allowlist': '1000000000000000021' },
        config,
      ),
    ).toBe(false);
    // An empty allowlist is a valid empty list.
    expect(parseFieldInput(f('discord.dm.allowlist'), '')).toEqual({
      ok: true,
      remove: false,
      value: [],
    });
  });

  it('checks each line, and how many there are', () => {
    expect(parseFieldInput(f('discord.dm.allowlist'), '1000000000000000021\nMorgan')).toEqual({
      ok: false,
      problem: 'line 2: not in the expected form (^\\d{5,25}$)',
    });
    expect(parseFieldInput(f('discord.dm.redirect_lines'), '  \n')).toEqual({
      ok: false,
      problem: 'needs at least 1 line',
    });
    const many = Array.from({ length: 21 }, (_, i) => `Line ${String(i)}`).join('\n');
    expect(parseFieldInput(f('discord.dm.redirect_lines'), many)).toEqual({
      ok: false,
      problem: 'at most 20 lines',
    });
    expect(parseFieldInput(f('discord.dm.redirect_lines'), 'x'.repeat(301))).toEqual({
      ok: false,
      problem: 'line 1: at most 300 characters',
    });
    expect(parseFieldInput(f('discord.dm.redirect_channel_id'), 'general')).toMatchObject({
      ok: false,
    });
    const r = buildChanges(fields, { 'discord.dm.allowlist': 'Taylor' }, config);
    expect(r.changes).toEqual([]);
    expect(r.problems).toEqual([
      'discord.dm.allowlist: line 1: not in the expected form (^\\d{5,25}$)',
    ]);
  });

  it('reads the keys of a channel from the schema, with their meanings at the full key', () => {
    expect(channels.itemFields?.map((x) => [x.key, x.kind])).toEqual([
      ['id', 'string'],
      ['name', 'string'],
      ['visibility', 'enum'],
      ['audience', 'list'],
      ['require_mention', 'boolean'],
      ['conversation.mode', 'enum'],
      ['conversation.aliases', 'list'],
      ['conversation.active_window_minutes', 'integer'],
      ['conversation.min_gap_seconds', 'integer'],
      ['conversation.max_turns_per_10min', 'integer'],
      ['conversation.lull_after_seconds', 'integer'],
      ['conversation.fairness_last_turns', 'integer'],
      ['proactive.enabled', 'boolean'],
      ['proactive.after_silence_minutes', 'integer'],
      ['proactive.min_gap_minutes', 'integer'],
      ['proactive.max_per_day', 'integer'],
      ['proactive.probability', 'number'],
      ['proactive.continuation_after_minutes', 'integer'],
      ['persona_mode', 'string'],
    ]);
    expect(item('conversation.mode').description).toBe('addressed | group');
    expect(item('id')).toMatchObject({ optional: false, hasDefault: false });
    expect(item('audience').optional).toBe(true);
    expect(item('conversation.aliases')).toMatchObject({ maxItems: 10 });
    expect(item('proactive.continuation_after_minutes')).toMatchObject({
      nullable: true,
      max: 1440,
    });
    expect(matchesSearch(channels, 'proactive')).toBe(true);
    expect(matchesSearch(channels, 'own conversation')).toBe(true);
  });

  it('sends each edited key of a channel at its index, so the rest of the file stays', () => {
    const draft = {
      'discord.channels': {
        items: [
          keep(0, { 'conversation.mode': 'group', 'proactive.enabled': true, name: 'general' }),
          keep(1, {
            'proactive.continuation_after_minutes': '',
            'conversation.aliases': 'yu\nyuyu',
          }),
        ],
      },
    };
    const r = buildChanges(fields, draft, config);
    expect(r.problems).toEqual([]);
    expect(r.changes).toEqual([
      { path: ['discord', 'channels', 0, 'conversation', 'mode'], value: 'group' },
      { path: ['discord', 'channels', 0, 'proactive', 'enabled'], value: true },
      { path: ['discord', 'channels', 1, 'conversation', 'aliases'], value: ['yu', 'yuyu'] },
      { path: ['discord', 'channels', 1, 'proactive', 'continuation_after_minutes'], value: null },
    ]);
    expect(r.lines.map((l) => l.key)).toEqual([
      'discord.channels[0].conversation.mode',
      'discord.channels[0].proactive.enabled',
      'discord.channels[1].conversation.aliases',
      'discord.channels[1].proactive.continuation_after_minutes',
    ]);
    expect(isFieldChanged(channels, draft, config)).toBe(true);
    expect(
      isFieldChanged(channels, { 'discord.channels': listDraftOf(channels, config) }, config),
    ).toBe(false);
  });

  it('removes channels from the last one down and appends new ones with only what differs from the defaults', () => {
    const draft = {
      'discord.channels': {
        items: [
          keep(1, { require_mention: true }),
          added({
            id: '1000000000000000013',
            name: 'streams',
            require_mention: true, // the default: not written
            'conversation.mode': 'group',
            'proactive.probability': '0.5',
          }),
          added({ id: '1000000000000000014' }),
        ],
      },
    };
    const r = buildChanges(fields, draft, config);
    expect(r.problems).toEqual([]);
    expect(r.changes).toEqual([
      { path: ['discord', 'channels', 1, 'require_mention'], value: true },
      { path: ['discord', 'channels', 0], remove: true },
      {
        path: ['discord', 'channels', 1],
        value: {
          id: '1000000000000000013',
          name: 'streams',
          conversation: { mode: 'group' },
          proactive: { probability: 0.5 },
        },
      },
      { path: ['discord', 'channels', 2], value: { id: '1000000000000000014' } },
    ]);
    expect(r.lines.find((l) => l.key === 'discord.channels[0]')).toMatchObject({
      after: '(removed)',
    });
    expect(r.lines.find((l) => l.key === 'discord.channels[2]')).toMatchObject({
      before: '(not set)',
      after: '{"id":"1000000000000000014"}',
    });
  });

  it('needs an id and valid keys for a new channel', () => {
    const r = buildChanges(
      fields,
      {
        'discord.channels': {
          items: [keep(0), keep(1), added({ name: 'voice-text', persona_mode: 'Loud!' })],
        },
      },
      config,
    );
    expect(r.changes).toEqual([]);
    expect(r.problems).toEqual([
      'discord.channels[2].id: enter a value',
      'discord.channels[2].persona_mode: not in the expected form (^[a-z][a-z0-9_-]{0,30}$)',
    ]);
    expect(
      buildChanges(
        fields,
        { 'discord.channels': { items: [keep(0), keep(1), added({ id: '' })] } },
        config,
      ).problems,
    ).toEqual(['discord.channels[2].id: not in the expected form (^\\d{5,25}$)']);
  });

  it('holds the rules of the loader: a private channel needs an audience, a public one the n-gram guard', () => {
    const privateEmpty = buildChanges(
      fields,
      {
        'discord.channels': {
          items: [keep(0, { visibility: 'private' }), keep(1, { audience: '' })],
        },
      },
      config,
    );
    expect(privateEmpty.rules).toEqual([
      {
        key: 'discord.channels[0].audience',
        index: 0,
        problem: 'a private channel needs an audience (person ids, one per line)',
      },
      {
        key: 'discord.channels[1].audience',
        index: 1,
        problem: 'a private channel needs an audience (person ids, one per line)',
      },
    ]);
    expect(privateEmpty.problems).toContain(
      'discord.channels[0].audience: a private channel needs an audience (person ids, one per line)',
    );
    const withAudience = buildChanges(
      fields,
      {
        'discord.channels': {
          items: [
            keep(0, { visibility: 'private', audience: 'discord:1000000000000000021' }),
            keep(1),
          ],
        },
      },
      config,
    );
    expect(withAudience.rules).toEqual([]);
    expect(withAudience.changes).toEqual([
      { path: ['discord', 'channels', 0, 'visibility'], value: 'private' },
      { path: ['discord', 'channels', 0, 'audience'], value: ['discord:1000000000000000021'] },
    ]);
    // Turning the n-gram guard off breaks the rule for the public channel only.
    const ngramOff = buildChanges(fields, { 'output_guard.ngram': false }, config);
    expect(ngramOff.rules).toEqual([
      {
        key: 'discord.channels[0].visibility',
        index: 0,
        problem: 'a public channel needs output_guard.ngram: true',
      },
    ]);
    // A new channel is public by default; with Discord off the rule does not apply.
    const newPublic = buildChanges(
      fields,
      {
        'output_guard.ngram': false,
        'discord.channels': { items: [keep(1), added({ id: '1000000000000000013' })] },
      },
      config,
    );
    expect(newPublic.rules.map((x) => x.key)).toEqual(['discord.channels[1].visibility']);
    expect(
      buildChanges(fields, { 'output_guard.ngram': false, 'discord.enabled': false }, config).rules,
    ).toEqual([]);
  });

  it('renders the channels as cards with Add, the lists as text areas, and a removed channel with Restore', () => {
    const html = renderToStaticMarkup(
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
    expect(html).toContain('Add channel');
    expect(html).toContain('general');
    expect(html).toContain('inner-circle');
    expect(html).toContain('1000000000000000012');
    expect(html).toContain('Whether she may start a conversation here on her own');
    expect(html).toContain('<textarea');
    expect(html).toContain('See you on the server!');
    expect(html).toContain('one per line · 1 – 20 lines · each at most 300 characters');
    expect(html).toContain('cfg-discord.channels-0-conversation.mode');
    expect(html).toContain('cfg-discord.channels-1-conversation.mode');
    // Only the backup-like list that names an environment variable stays read-only JSON.
    expect(html.split('Edit these in the YAML tab.')).toHaveLength(2);

    const row = renderToStaticMarkup(
      <FieldRow
        field={channels}
        view={view}
        config={config}
        draft={{
          'discord.channels': {
            items: [keep(1, { audience: '' }), added({ id: '1000000000000000013' })],
          },
        }}
        onChange={() => undefined}
        onRevert={() => undefined}
        locked={false}
        rules={ruleProblems(
          fields,
          {
            'discord.channels': {
              items: [keep(1, { audience: '' }), added({ id: '1000000000000000013' })],
            },
          },
          config,
        )}
      />,
    );
    expect(row).toContain('data-changed="true"');
    expect(row).toContain('removed');
    expect(row).toContain('Restore');
    expect(row).toContain('new');
    expect(row).toContain('1 to fix');
    expect(row).toContain('a private channel needs an audience');
    expect(row).toContain('Undo every edit of this list');
  });

  it('starts a list draft from the loaded entries and orders kept entries before new ones', () => {
    expect(listDraftOf(channels, config)).toEqual({ items: [keep(0), keep(1)] });
    expect(
      orderedItems({ items: [added({ id: '1000000000000000013' }), keep(1), keep(0)] }).map(
        (x) => x.origin,
      ),
    ).toEqual([0, 1, null]);
    expect(listText(['a', 'b'])).toBe('a\nb');
  });
});

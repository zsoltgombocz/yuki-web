// @vitest-environment jsdom
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsForm } from '../src/components/settings-form';
import {
  buildChanges,
  configViewSchema,
  flattenSchema,
  type ConfigDraft,
  type ConfigView,
} from '../src/lib/settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SNOWFLAKE = { type: 'string', pattern: '^\\d{5,25}$' };
const schema = {
  type: 'object',
  properties: {
    discord: {
      type: 'object',
      properties: {
        dm: {
          default: {},
          type: 'object',
          properties: { allowlist: { default: [], type: 'array', items: SNOWFLAKE } },
          additionalProperties: false,
        },
        channels: {
          default: [],
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: SNOWFLAKE,
              name: { type: 'string', minLength: 1, maxLength: 60 },
              visibility: { default: 'public', type: 'string', enum: ['public', 'private'] },
              audience: {
                type: 'array',
                items: { type: 'string', pattern: '^[a-z]+:[^\\s:]+$' },
              },
              conversation: {
                default: {},
                type: 'object',
                properties: {
                  mode: { default: 'addressed', type: 'string', enum: ['addressed', 'group'] },
                },
                additionalProperties: false,
              },
            },
            required: ['id'],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  additionalProperties: false,
};
const config = {
  discord: {
    dm: { allowlist: [] },
    channels: [
      {
        id: '1000000000000000011',
        name: 'general',
        visibility: 'public',
        conversation: { mode: 'addressed' },
      },
      {
        id: '1000000000000000012',
        name: 'lounge',
        visibility: 'public',
        conversation: { mode: 'group' },
      },
    ],
  },
};
const view: ConfigView = configViewSchema.parse({
  file: '/etc/yuki/config.yaml',
  text: '',
  base: 'c'.repeat(64),
  config,
  problems: [],
  deprecations: [],
  schema,
  descriptions: {},
  readOnly: [],
  env: [],
});
const fields = flattenSchema(view);

let latest: ConfigDraft = {};
function Harness() {
  const [draft, setDraft] = useState<ConfigDraft>({});
  useEffect(() => {
    latest = draft;
  });
  return (
    <SettingsForm
      view={view}
      config={config}
      fields={fields}
      draft={draft}
      onChange={(k, v) => {
        setDraft((d) => ({ ...d, [k]: v }));
      }}
      onRevert={(k) => {
        setDraft((d) => Object.fromEntries(Object.entries(d).filter(([x]) => x !== k)));
      }}
      locked={false}
    />
  );
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  latest = {};
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<Harness />);
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

/** Types into a React-controlled input or text area the way a user would. */
function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const byId = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`no element #${id}`);
  return el as T;
};

const button = (label: string, within: ParentNode = container): HTMLButtonElement => {
  const found = [...within.querySelectorAll('button')].find((b) => b.textContent === label);
  if (found === undefined) throw new Error(`no button ${label}`);
  return found;
};

const click = (el: HTMLElement): void => {
  act(() => {
    el.click();
  });
};

describe('editing channels and the DM allowlist in the form', () => {
  it('removes a channel, adds one and edits a list, as changes the core splices in', () => {
    const first = container.querySelector('[data-entry="0"]');
    if (first === null) throw new Error('no first channel');
    click(button('Remove', first));
    expect(container.textContent).toContain('removed');
    click(button('Add channel'));
    // The kept channel is now first, the new one second.
    typeInto(byId<HTMLInputElement>('cfg-discord.channels-1-id'), '1000000000000000013');
    typeInto(byId<HTMLInputElement>('cfg-discord.channels-1-name'), 'streams');
    typeInto(byId<HTMLInputElement>('cfg-discord.channels-0-name'), 'the-lounge');
    typeInto(
      byId<HTMLTextAreaElement>('cfg-discord.dm.allowlist'),
      '1000000000000000021\n1000000000000000022',
    );
    expect(buildChanges(fields, latest, config)).toMatchObject({
      problems: [],
      changes: [
        {
          path: ['discord', 'dm', 'allowlist'],
          value: ['1000000000000000021', '1000000000000000022'],
        },
        { path: ['discord', 'channels', 1, 'name'], value: 'the-lounge' },
        { path: ['discord', 'channels', 0], remove: true },
        { path: ['discord', 'channels', 1], value: { id: '1000000000000000013', name: 'streams' } },
      ],
    });

    // Restoring the removed channel puts it back in its place; the new one moves after it.
    click(button('Restore'));
    expect(buildChanges(fields, latest, config).changes).toEqual([
      {
        path: ['discord', 'dm', 'allowlist'],
        value: ['1000000000000000021', '1000000000000000022'],
      },
      { path: ['discord', 'channels', 1, 'name'], value: 'the-lounge' },
      { path: ['discord', 'channels', 2], value: { id: '1000000000000000013', name: 'streams' } },
    ]);
  });

  it('shows a broken rule on the channel it is about', () => {
    click(button('Add channel'));
    typeInto(byId<HTMLInputElement>('cfg-discord.channels-2-id'), '1000000000000000013');
    const select = container.querySelector<HTMLSelectElement>(
      '[data-entry="2"] select[aria-label="visibility"]',
    );
    if (select === null) throw new Error('no visibility select');
    act(() => {
      select.value = 'private';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const card = container.querySelector('[data-entry="2"]');
    expect(card?.textContent).toContain('a private channel needs an audience');
    expect(buildChanges(fields, latest, config).problems).toEqual([
      'discord.channels[2].audience: a private channel needs an audience (person ids, one per line)',
    ]);
    typeInto(
      byId<HTMLTextAreaElement>('cfg-discord.channels-2-audience'),
      'discord:1000000000000000021',
    );
    expect(buildChanges(fields, latest, config)).toMatchObject({
      problems: [],
      changes: [
        {
          path: ['discord', 'channels', 2],
          value: {
            id: '1000000000000000013',
            visibility: 'private',
            audience: ['discord:1000000000000000021'],
          },
        },
      ],
    });
  });
});

import { describe, expect, it } from 'vitest';
import { confirmsName, epochAvailability, epochCountsLine } from '../src/lib/epoch';
import { DEFAULT_PERSONA_NAME, personaNameOf } from '../src/lib/persona-name';

describe('personaNameOf', () => {
  it('uses the name the core reports', () => {
    expect(personaNameOf({ persona: { name: 'Morgan', epoch: null } })).toBe('Morgan');
    expect(personaNameOf({ persona: { name: '  Morgan ', epoch: null } })).toBe('Morgan');
  });
  it('falls back to Yuki without a status, without a persona field or with an empty name', () => {
    expect(DEFAULT_PERSONA_NAME).toBe('Yuki');
    expect(personaNameOf(undefined)).toBe('Yuki');
    expect(personaNameOf({})).toBe('Yuki');
    expect(personaNameOf({ persona: { name: ' ', epoch: null } })).toBe('Yuki');
  });
});

describe('epochAvailability', () => {
  const epoch = { id: 'ep-1', startedAt: '2026-12-15T10:00:00.000Z' };
  it('is unsupported on a core that does not report the persona', () => {
    expect(epochAvailability({})).toEqual({ kind: 'unsupported' });
  });
  it('is ready with the name and the active epoch, or none', () => {
    expect(epochAvailability({ persona: { name: 'Morgan', epoch: null } })).toEqual({
      kind: 'ready',
      name: 'Morgan',
      epoch: null,
    });
    expect(epochAvailability({ persona: { name: 'Morgan', epoch } })).toEqual({
      kind: 'ready',
      name: 'Morgan',
      epoch,
    });
  });
  it('cannot confirm an empty name or one longer than 40 characters', () => {
    expect(epochAvailability({ persona: { name: '', epoch: null } }).kind).toBe('bad_name');
    expect(epochAvailability({ persona: { name: 'n'.repeat(41), epoch } }).kind).toBe('bad_name');
    expect(epochAvailability({ persona: { name: 'n'.repeat(40), epoch } }).kind).toBe('ready');
  });
});

describe('confirmsName', () => {
  it('accepts the exact name, ignoring spaces around it', () => {
    expect(confirmsName('Morgan', 'Morgan')).toBe(true);
    expect(confirmsName('  Morgan ', 'Morgan')).toBe(true);
  });
  it.each(['', ' ', 'morgan', 'MORGAN', 'Morga', 'Morgan!', 'Mor gan'])('refuses %j', (typed) => {
    expect(confirmsName(typed, 'Morgan')).toBe(false);
  });
  it('never confirms an empty name', () => {
    expect(confirmsName('', '')).toBe(false);
  });
});

describe('epochCountsLine', () => {
  const epoch = {
    id: 'ep-1',
    startedAt: '2026-12-15T10:00:00.000Z',
    name: 'Morgan',
    memories: 12,
    shares: 1,
    notes: 0,
  };
  it('says what a clean start archived', () => {
    expect(epochCountsLine({ action: 'persona_epoch_new', epoch })).toBe(
      'Archived: 12 memories, 1 share item, 0 notes.',
    );
  });
  it('says what a revert restored', () => {
    expect(
      epochCountsLine({ action: 'persona_epoch_revert', epoch: { ...epoch, memories: 1 } }),
    ).toBe('Restored: 1 memory, 1 share item, 0 notes.');
  });
  it('is null without an epoch part', () => {
    expect(epochCountsLine({ action: 'persona_epoch_new' })).toBeNull();
  });
});

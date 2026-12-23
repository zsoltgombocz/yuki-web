import { describe, expect, it } from 'vitest';
import {
  FALLBACK_PROFILE,
  INITIAL_AVATAR,
  addMessage,
  approach,
  blinkAmount,
  currentLook,
  latestReply,
  moodStrength,
  mouthOpen,
  nextBlink,
  nextGaze,
  parseTalkEvent,
  postureOffsets,
  reduceStage,
  statePose,
  stageProfileSchema,
  type AvatarModel,
  type StageProfile,
  type StageSignal,
} from '../src/lib/talk';

const profile: StageProfile = {
  ...FALLBACK_PROFILE,
  baseline: {
    ...FALLBACK_PROFILE.baseline,
    face: { smug: 0.4 },
    tempo: 0.8,
    mood_fade_minutes: 10,
  },
  moods: { happy: { face: { happy: 1 }, posture: 'open', tempo: 1.2 } },
};

const run = (signals: StageSignal[], start = INITIAL_AVATAR, at = 1000): AvatarModel =>
  signals.reduce((m, s) => reduceStage(m, s, at), start);

describe('talk stream events', () => {
  it('parses messages and the stage signals it knows, and drops the rest', () => {
    expect(
      parseTalkEvent(
        JSON.stringify({
          type: 'message',
          message: { id: 'R1', role: 'yuki', text: 'hi', time: '2026-12-23T10:00:00.000Z' },
        }),
      ),
    ).toMatchObject({ kind: 'message', message: { id: 'R1' } });
    expect(
      parseTalkEvent(
        JSON.stringify({
          type: 'stage',
          event: {
            seq: 1,
            at: 'x',
            signal: { t: 'state', state: 'thinking', activity: 'reading' },
          },
        }),
      ),
    ).toEqual({ kind: 'signal', signal: { t: 'state', state: 'thinking', activity: 'reading' } });
    expect(
      parseTalkEvent(
        JSON.stringify({ type: 'stage', event: { seq: 2, at: 'x', signal: { t: 'teleport' } } }),
      ),
    ).toBeNull();
    expect(parseTalkEvent('not json')).toBeNull();
  });

  it('reads the profile contract the core sends', () => {
    expect(stageProfileSchema.safeParse(FALLBACK_PROFILE).success).toBe(true);
  });
});

describe('the avatar state', () => {
  it('follows state, mood and speech signals', () => {
    const m = run([
      { t: 'state', state: 'thinking', activity: 'reading' },
      { t: 'mood', mood: 'happy', intensity: 0.8 },
      { t: 'state', state: 'speaking' },
      { t: 'speech_start', utteranceId: 'R1', durationMs: 3000, audio: 'text' },
    ]);
    expect(m).toEqual({
      state: 'speaking',
      reading: false,
      sleeping: false,
      mood: { mood: 'happy', intensity: 0.8, atMs: 1000 },
      speech: { utteranceId: 'R1', startMs: 1000, durationMs: 3000 },
    });
    const ended = reduceStage(m, { t: 'speech_end', utteranceId: 'R1' }, 4000);
    expect(ended.speech).toBeNull();
    expect(reduceStage(m, { t: 'speech_end', utteranceId: 'OTHER' }, 4000).speech).not.toBeNull();
    expect(run([{ t: 'state', state: 'thinking', activity: 'reading' }]).reading).toBe(true);
  });

  it('sleeps in quiet hours and wakes when someone talks to her', () => {
    const asleep = run([{ t: 'ambient', behavior: 'sleep', active: true }]);
    expect(asleep.sleeping).toBe(true);
    expect(statePose(asleep).eyesClosed).toBe(1);
    const woken = reduceStage(asleep, { t: 'state', state: 'listening' }, 2000);
    expect(woken.sleeping).toBe(false);
    expect(statePose(woken).eyesClosed).toBe(0);
  });

  it('gives each state its own pose', () => {
    const pose = (s: StageSignal) => statePose(run([s]));
    expect(pose({ t: 'state', state: 'listening' }).lean).toBeGreaterThan(0);
    expect(pose({ t: 'state', state: 'thinking' }).gaze?.y).toBeGreaterThan(0);
    expect(pose({ t: 'state', state: 'thinking', activity: 'reading' }).gaze?.y).toBeLessThan(0);
    expect(pose({ t: 'state', state: 'idle' }).gaze).toBeNull();
  });
});

describe('mood fading and the look', () => {
  const mood = { mood: 'happy' as const, intensity: 0.8, atMs: 0 };

  it('fades a mood linearly to nothing over the fade time', () => {
    expect(moodStrength(mood, 0, 10)).toBeCloseTo(0.8);
    expect(moodStrength(mood, 5 * 60_000, 10)).toBeCloseTo(0.4);
    expect(moodStrength(mood, 20 * 60_000, 10)).toBe(0);
    expect(moodStrength(null, 0, 10)).toBe(0);
  });

  it('blends the mood look over the baseline, then returns to the baseline', () => {
    const now = currentLook(profile, mood, 0);
    expect(now.face.happy).toBeCloseTo(0.8);
    expect(now.face.smug).toBeCloseTo(0.08);
    expect(now.posture).toBe('open');
    expect(now.tempo).toBeCloseTo(0.8 * 0.2 + 1.2 * 0.8);
    const later = currentLook(profile, mood, 9 * 60_000);
    expect(later.posture).toBe('neutral');
    expect(currentLook(profile, mood, 11 * 60_000)).toEqual({
      face: { smug: 0.4 },
      posture: 'neutral',
      tempo: 0.8,
      strength: 0,
    });
    expect(currentLook(profile, { ...mood, mood: 'sad' }, 0).strength).toBe(0);
  });
});

describe('blinking, mouth and motion', () => {
  it('blinks within the range, less while speaking, sometimes twice', () => {
    expect(nextBlink([2, 6], () => 0, 'idle')).toEqual({ inMs: 2000, double: true });
    expect(nextBlink([2, 6], () => 0.999, 'idle').inMs).toBe(5996);
    expect(nextBlink([2, 6], () => 0.5, 'speaking')).toEqual({ inMs: 6000, double: false });
    expect(blinkAmount(60, false)).toBe(1);
    expect(blinkAmount(0, false)).toBe(0);
    expect(blinkAmount(200, false)).toBe(0);
    expect(blinkAmount(280, true)).toBe(1);
  });

  it('moves the mouth only during the utterance', () => {
    const speech = { utteranceId: 'R1', startMs: 1000, durationMs: 2000 };
    expect(mouthOpen(speech, 500)).toBe(0);
    expect(mouthOpen(speech, 3500)).toBe(0);
    expect(mouthOpen(null, 1500)).toBe(0);
    const samples = Array.from({ length: 40 }, (_, i) => mouthOpen(speech, 1000 + i * 50));
    expect(Math.max(...samples)).toBeGreaterThan(0.5);
    expect(samples.every((v) => v >= 0 && v <= 1)).toBe(true);
  });

  it('wanders the gaze mostly near the viewer', () => {
    const near = nextGaze(() => 0.9);
    expect(Math.abs(near.x)).toBeLessThanOrEqual(0.12);
    expect(near.holdMs).toBeGreaterThanOrEqual(1200);
    expect(Math.abs(nextGaze(() => 0.1).x)).toBeLessThanOrEqual(0.6);
  });

  it('has offsets for every posture and eases toward targets', () => {
    expect(postureOffsets('arms_crossed').armsIn).toBeGreaterThan(0.5);
    expect(postureOffsets('neutral')).toEqual({
      spine: 0,
      headTilt: 0,
      headTurn: 0,
      armsUp: 0,
      armsIn: 0,
      shoulders: 0,
    });
    expect(approach(0, 1, 0, 100)).toBe(0);
    expect(approach(0, 1, 100_000, 100)).toBeCloseTo(1);
    expect(approach(0, 1, 100, 0)).toBe(1);
  });
});

describe('scrollback', () => {
  it('adds a message once and finds her latest reply', () => {
    const a = { id: 'M1', role: 'owner' as const, text: 'hi', time: 't1' };
    const b = { id: 'R1', role: 'yuki' as const, text: 'oh', time: 't2' };
    const list = addMessage(addMessage(addMessage([], a), b), b);
    expect(list.map((m) => m.id)).toEqual(['M1', 'R1']);
    expect(latestReply(list)?.id).toBe('R1');
    expect(latestReply([a])).toBeUndefined();
    expect(addMessage(list, { ...a, id: 'M2' }, 2).map((m) => m.id)).toEqual(['R1', 'M2']);
  });
});

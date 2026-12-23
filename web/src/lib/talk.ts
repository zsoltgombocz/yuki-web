import { z } from 'zod';

/*
 * The talk page (contract 2.31.0): messages, her avatar's stage signals and body language, and
 * the pure motion logic the renderer runs every frame. Nothing here touches the DOM or WebGL,
 * so every rule (state reactions, mood fading, blinking, mouth movement) is tested on its own.
 */

/** The release that brought the talk page. */
export const TALK_MIN_CORE = 'yuki-core 0.23.0 (contract 2.31.0)';

export const MOODS = [
  'happy',
  'funny',
  'playful',
  'joking',
  'excited',
  'teasing',
  'curious',
  'thinking',
  'shy',
  'pout',
  'sad',
  'panic',
  'sleepy',
  'calm',
] as const;
export type Mood = (typeof MOODS)[number];

export const FACES = [
  'happy',
  'angry',
  'sad',
  'relaxed',
  'surprised',
  'smug',
  'halfLidded',
  'pout',
  'blush',
  'browRaise',
] as const;
export type Face = (typeof FACES)[number];

export const POSTURES = [
  'neutral',
  'open',
  'lean_in',
  'hand_on_hip',
  'head_tilt',
  'chin_on_finger',
  'look_away',
  'arms_crossed',
  'slumped',
  'shoulders_up',
  'hands_up',
  'sagging',
] as const;
export type Posture = (typeof POSTURES)[number];

const faceWeights = z.partialRecord(z.enum(FACES), z.number());
const lookSchema = z.object({ face: faceWeights, posture: z.enum(POSTURES), tempo: z.number() });
export type MoodLook = z.infer<typeof lookSchema>;

/** `GET /api/v1/talk/stage-profile`. */
export const stageProfileSchema = z.object({
  baseline: z.object({
    face: faceWeights,
    posture: z.enum(POSTURES),
    tempo: z.number(),
    blink_seconds: z.tuple([z.number(), z.number()]),
    gesture_rate: z.number(),
    mood_fade_minutes: z.number(),
  }),
  moods: z.partialRecord(z.enum(MOODS), lookSchema),
  gestures: z.record(
    z.string(),
    z.object({ probability: z.number(), cooldown_seconds: z.number() }),
  ),
  ambient: z.record(z.string(), z.boolean()),
  sleep: z.boolean(),
  source: z.enum(['default', 'persona']),
});
export type StageProfile = z.infer<typeof stageProfileSchema>;

/** Used until the profile arrives (and on a core without it): calm, ordinary. */
export const FALLBACK_PROFILE: StageProfile = {
  baseline: {
    face: { relaxed: 0.2 },
    posture: 'neutral',
    tempo: 1,
    blink_seconds: [2, 6],
    gesture_rate: 0.4,
    mood_fade_minutes: 5,
  },
  moods: {},
  gestures: {},
  ambient: {},
  sleep: true,
  source: 'default',
};

/** One message of the page. */
export const talkMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['owner', 'yuki']),
  text: z.string(),
  time: z.string(),
  mood: z.string().optional(),
  expression: z.string().optional(),
  runId: z.string().optional(),
});
export type TalkMessage = z.infer<typeof talkMessageSchema>;

/** `GET /api/v1/talk/history`. */
export const talkHistorySchema = z.object({ lane: z.string(), items: z.array(talkMessageSchema) });

/** `POST /api/v1/talk/messages` → 202. */
export const talkAcceptedSchema = z.object({ eventId: z.string() });

export const STATES = ['idle', 'listening', 'thinking', 'speaking', 'settling'] as const;
export type AvatarState = (typeof STATES)[number];

/** One stage signal (the renderer ignores kinds it does not know yet). */
export const stageSignalSchema = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('state'),
    state: z.enum(STATES),
    activity: z.literal('reading').optional(),
  }),
  z.object({
    t: z.literal('mood'),
    mood: z.enum(MOODS),
    intensity: z.number(),
    expression: z.string().optional(),
  }),
  z.object({
    t: z.literal('gesture'),
    name: z.string(),
    utteranceId: z.string(),
    at_ms: z.number(),
  }),
  z.object({
    t: z.literal('speech_start'),
    utteranceId: z.string(),
    durationMs: z.number(),
    audio: z.enum(['text', 'tts']),
  }),
  z.object({
    t: z.literal('viseme'),
    utteranceId: z.string(),
    at_ms: z.number(),
    viseme: z.string(),
    weight: z.number(),
  }),
  z.object({ t: z.literal('speech_end'), utteranceId: z.string() }),
  z.object({ t: z.literal('ambient'), behavior: z.string(), active: z.boolean() }),
]);
export type StageSignal = z.infer<typeof stageSignalSchema>;

/** One event of `GET /api/v1/talk/stream`. */
export const talkStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message'), message: talkMessageSchema }),
  z.object({
    type: z.literal('stage'),
    event: z.object({ seq: z.number(), at: z.string(), signal: z.unknown() }),
  }),
]);

/** A stream event as the page uses it: a message, a signal it knows, or nothing. */
export type TalkEvent =
  { kind: 'message'; message: TalkMessage } | { kind: 'signal'; signal: StageSignal };

/** Parses one SSE `data:` of the talk stream; null for anything unknown. */
export function parseTalkEvent(data: string): TalkEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  const e = talkStreamEventSchema.safeParse(json);
  if (!e.success) return null;
  if (e.data.type === 'message') return { kind: 'message', message: e.data.message };
  const s = stageSignalSchema.safeParse(e.data.event.signal);
  return s.success ? { kind: 'signal', signal: s.data } : null;
}

/** What the avatar knows at a moment: built from stage signals by {@link reduceStage}. */
export type AvatarModel = {
  state: AvatarState;
  reading: boolean;
  sleeping: boolean;
  mood: { mood: Mood; intensity: number; atMs: number } | null;
  speech: { utteranceId: string; startMs: number; durationMs: number } | null;
};

export const INITIAL_AVATAR: AvatarModel = {
  state: 'idle',
  reading: false,
  sleeping: false,
  mood: null,
  speech: null,
};

/** The avatar after one signal (pure). */
export function reduceStage(m: AvatarModel, s: StageSignal, nowMs: number): AvatarModel {
  switch (s.t) {
    case 'state':
      return {
        ...m,
        state: s.state,
        reading: s.activity === 'reading',
        // Someone talks to her: she is awake.
        sleeping: s.state === 'idle' ? m.sleeping : false,
        speech: s.state === 'speaking' || s.state === 'settling' ? m.speech : null,
      };
    case 'mood':
      return { ...m, mood: { mood: s.mood, intensity: s.intensity, atMs: nowMs } };
    case 'speech_start':
      return {
        ...m,
        speech: { utteranceId: s.utteranceId, startMs: nowMs, durationMs: s.durationMs },
      };
    case 'speech_end':
      return m.speech?.utteranceId === s.utteranceId ? { ...m, speech: null } : m;
    case 'ambient':
      return s.behavior === 'sleep' ? { ...m, sleeping: s.active } : m;
    case 'gesture':
    case 'viseme':
      return m;
  }
}

/** How strong the mood still is: it fades linearly to nothing over `fadeMinutes`. */
export function moodStrength(
  mood: AvatarModel['mood'],
  nowMs: number,
  fadeMinutes: number,
): number {
  if (mood === null) return 0;
  const fade = Math.max(1, fadeMinutes * 60_000);
  const left = 1 - Math.max(0, nowMs - mood.atMs) / fade;
  return Math.max(0, Math.min(1, mood.intensity * left));
}

/** The face, posture and tempo now: the mood's look blended over the baseline by its strength. */
export function currentLook(
  profile: StageProfile,
  mood: AvatarModel['mood'],
  nowMs: number,
): MoodLook & { strength: number } {
  const base = profile.baseline;
  const k = moodStrength(mood, nowMs, base.mood_fade_minutes);
  const look = mood !== null ? profile.moods[mood.mood] : undefined;
  if (look === undefined || k === 0)
    return { face: { ...base.face }, posture: base.posture, tempo: base.tempo, strength: 0 };
  const face: Partial<Record<Face, number>> = {};
  for (const f of FACES) {
    const v = (base.face[f] ?? 0) * (1 - k) + (look.face[f] ?? 0) * k;
    if (v > 0.001) face[f] = Math.round(v * 1000) / 1000;
  }
  return {
    face,
    posture: k >= 0.3 ? look.posture : base.posture,
    tempo: base.tempo * (1 - k) + look.tempo * k,
    strength: k,
  };
}

/** The next blink: when (ms from now) and whether it is a double blink. */
export function nextBlink(
  range: readonly [number, number],
  random: () => number,
  state: AvatarState,
): { inMs: number; double: boolean } {
  const [lo, hi] = range;
  // She blinks less while she talks.
  const scale = state === 'speaking' ? 1.5 : 1;
  return { inMs: Math.round((lo + (hi - lo) * random()) * 1000 * scale), double: random() < 0.15 };
}

/** How closed the eyes are `ms` into a blink (0 open, 1 closed): a 160 ms close-and-open. */
export function blinkAmount(ms: number, double: boolean): number {
  const one = (t: number): number => (t < 0 || t > 160 ? 0 : t < 60 ? t / 60 : 1 - (t - 60) / 100);
  return double ? Math.max(one(ms), one(ms - 220)) : one(ms);
}

/**
 * How open the mouth is while she speaks without a voice: syllable-like pulses along the
 * utterance, closed before it starts and after it ends.
 */
export function mouthOpen(speech: AvatarModel['speech'], nowMs: number): number {
  if (speech === null) return 0;
  const t = nowMs - speech.startMs;
  if (t < 0 || t > speech.durationMs) return 0;
  const syllable = 0.5 + 0.5 * Math.sin((t / 1000) * Math.PI * 2 * 4.2);
  const phrase = 0.65 + 0.35 * Math.sin((t / 1000) * Math.PI * 2 * 0.7 + 1.3);
  return Math.max(0, Math.min(1, syllable * phrase));
}

/** Breath (−1…1) at a time; tempo scales its rate. */
export function breath(tMs: number, tempo: number): number {
  return Math.sin((tMs / 1000) * Math.PI * 2 * 0.22 * tempo);
}

/** A small, slow sway of the head and body (radians), from overlapping slow waves. */
export function sway(tMs: number, tempo: number): { x: number; y: number; z: number } {
  const t = (tMs / 1000) * tempo;
  return {
    x: 0.02 * Math.sin(t * 0.37 + 0.5),
    y: 0.03 * Math.sin(t * 0.23 + 1.7) + 0.01 * Math.sin(t * 0.71),
    z: 0.015 * Math.sin(t * 0.29 + 2.3),
  };
}

/** Where to look next, relative to the viewer (−1…1), and for how long. */
export function nextGaze(random: () => number): { x: number; y: number; holdMs: number } {
  // Mostly at the viewer, sometimes a short glance away.
  const away = random() < 0.25;
  const spread = away ? 0.6 : 0.12;
  return {
    x: (random() * 2 - 1) * spread,
    y: (random() * 2 - 1) * spread * 0.5,
    holdMs: Math.round((away ? 400 + random() * 800 : 1200 + random() * 3000) / 1),
  };
}

/** Pose targets of a state (radians and offsets), before posture and mood. */
export type StatePose = {
  /** Forward lean of the upper body. */
  lean: number;
  /** Head tilt to the side. */
  tilt: number;
  /** Head pitch: positive looks down. */
  pitch: number;
  /** Gaze override (−1…1) or null to follow the gaze wander. */
  gaze: { x: number; y: number } | null;
  /** Extra eye closing (sleep, drowsy). */
  eyesClosed: number;
};

/** How a conversation state shows in her pose. */
export function statePose(m: AvatarModel): StatePose {
  if (m.sleeping && m.state === 'idle')
    return { lean: 0.05, tilt: 0.18, pitch: 0.35, gaze: null, eyesClosed: 1 };
  switch (m.state) {
    case 'listening':
      return { lean: 0.08, tilt: 0.05, pitch: 0.02, gaze: { x: 0, y: -0.15 }, eyesClosed: 0 };
    case 'thinking':
      return m.reading
        ? { lean: 0.06, tilt: 0, pitch: 0.25, gaze: { x: 0.1, y: -0.6 }, eyesClosed: 0.1 }
        : { lean: 0, tilt: -0.08, pitch: -0.12, gaze: { x: 0.45, y: 0.4 }, eyesClosed: 0 };
    case 'speaking':
      return { lean: 0.04, tilt: 0, pitch: 0, gaze: { x: 0, y: 0 }, eyesClosed: 0 };
    case 'settling':
    case 'idle':
      return { lean: 0, tilt: 0, pitch: 0, gaze: null, eyesClosed: 0 };
  }
}

/** Body offsets of a posture (radians), applied by the renderer to the bones it has. */
export type PostureOffsets = {
  spine: number;
  headTilt: number;
  headTurn: number;
  /** Upper arm lowering, 0 at the sides, 1 forward/raised. */
  armsUp: number;
  /** Arms brought together in front (crossed, hands up, chin). */
  armsIn: number;
  shoulders: number;
};

/** The offsets of each posture. */
export function postureOffsets(p: Posture): PostureOffsets {
  const o = (x: Partial<PostureOffsets>): PostureOffsets => ({
    spine: 0,
    headTilt: 0,
    headTurn: 0,
    armsUp: 0,
    armsIn: 0,
    shoulders: 0,
    ...x,
  });
  switch (p) {
    case 'neutral':
      return o({});
    case 'open':
      return o({ spine: -0.03, armsUp: 0.15 });
    case 'lean_in':
      return o({ spine: 0.12 });
    case 'hand_on_hip':
      return o({ armsUp: 0.2, headTilt: 0.06 });
    case 'head_tilt':
      return o({ headTilt: 0.2 });
    case 'chin_on_finger':
      return o({ armsUp: 0.6, armsIn: 0.5, headTilt: 0.05 });
    case 'look_away':
      return o({ headTurn: 0.35, headTilt: -0.05 });
    case 'arms_crossed':
      return o({ armsUp: 0.45, armsIn: 0.8, spine: -0.04 });
    case 'slumped':
      return o({ spine: 0.15, headTilt: 0.1, shoulders: -0.05 });
    case 'shoulders_up':
      return o({ shoulders: 0.08, armsUp: 0.2 });
    case 'hands_up':
      return o({ armsUp: 0.9, armsIn: 0.3, spine: -0.06 });
    case 'sagging':
      return o({ spine: 0.1, shoulders: -0.06 });
  }
}

/** Ease a value toward a target with a time constant (ms), frame-rate independent. */
export function approach(current: number, target: number, dtMs: number, tauMs: number): number {
  if (tauMs <= 0) return target;
  return target + (current - target) * Math.exp(-dtMs / tauMs);
}

/** The subtitle: her newest message of the page. */
export function latestReply(messages: readonly TalkMessage[]): TalkMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i--)
    if (messages[i]?.role === 'yuki') return messages[i];
  return undefined;
}

/** Adds a message to the scrollback once (by id), keeping the newest `max`. */
export function addMessage(list: readonly TalkMessage[], m: TalkMessage, max = 50): TalkMessage[] {
  if (list.some((x) => x.id === m.id)) return [...list];
  return [...list, m].slice(-max);
}

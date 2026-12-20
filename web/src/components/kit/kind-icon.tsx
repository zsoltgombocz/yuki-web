import type { KindIcon as KindIconName } from '../../lib/runs';
import {
  IconBubble,
  IconChip,
  IconClock,
  IconDatabase,
  IconGlobe,
  IconHeart,
  IconNight,
  IconSend,
  IconSparkle,
} from '../icons';

const ICONS = {
  chat: IconBubble,
  send: IconSend,
  heart: IconHeart,
  night: IconNight,
  globe: IconGlobe,
  clock: IconClock,
  sparkle: IconSparkle,
  chip: IconChip,
  database: IconDatabase,
} as const;

/** The icon of a run kind. */
export function KindIcon({ icon, className }: { icon: KindIconName; className?: string }) {
  const I = ICONS[icon];
  return <I {...(className !== undefined ? { className } : {})} />;
}

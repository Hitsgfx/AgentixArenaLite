// Where a library asset goes when you press Use. Pure, no runtime imports.
import type { LibTab } from './libindex';

export type UseAction = 'broll' | 'music' | 'sfx' | 'bg' | 'canvas' | 'download' | 'open';
export interface UserSfx { id: string; name: string; blob: Blob; t: number }
/** What Create needs from a library row (Drive or stock). */
export interface LibRowLike { id: string; name: string; tab: LibTab | 'stock' }

export function useAction(tab: LibTab | 'stock', greenOn: boolean): UseAction {
  switch (tab) {
    case 'broll': case 'stock': return 'broll';
    case 'music': return 'music';
    case 'sfx': return 'sfx';
    case 'backgrounds': return greenOn ? 'bg' : 'canvas';
    case 'lower': return 'download';
    case 'templates': return 'open';
  }
}

export function useBlocked(stage: string): string | null {
  if (stage === 'drop') return 'Open a video first';
  if (stage === 'working') return 'Wait for this video to finish';
  return null;
}

/** Start times that land inside the video (the last 50 ms is too short to hear), sorted. */
export const userSfxTimes = (list: { t: number }[], duration: number): number[] =>
  list.map((x) => x.t).filter((t) => t >= 0 && t <= duration - 0.05).sort((a, b) => a - b);

/** Where a user SFX goes when Use is pressed at `now`: inside the range userSfxTimes keeps (the playhead can sit at the very end). */
export const sfxPlaceTime = (now: number, duration: number): number => Math.max(0, Math.min(now, duration - 0.05));

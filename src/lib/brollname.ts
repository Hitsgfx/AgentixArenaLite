// Parses Drive B-roll file names like `coaching_books-and-publishing_pulling-book-from-shelf_01.mp4`.
// Pure; used by auto B-roll matching.
export interface NameFields { industry: string; sub: string; action: string; shot: string; words: string[] }

const SHOTS = ['close-up', 'wide', 'medium', 'aerial', 'overhead', 'pov'];
const spaced = (s: string) => s.replace(/-/g, ' ');

// folderPath is unused for now: names carry the fields (kept for the matcher's signature).
export function parseClipName(name: string, _folderPath: string): NameFields {
  const stem = name.replace(/\.[^./]+$/, '').toLowerCase();
  const parts = stem.split('_').filter((p) => !/^\d+$/.test(p));
  const shot = SHOTS.find((s) => new RegExp(`(^|[^a-z])${s}([^a-z]|$)`).test(stem)) ?? '';
  const words = stem.split(/[^a-z0-9]+/).filter((w) => w && !/^\d+$/.test(w));
  const [industry = '', sub = '', action = ''] = parts.length >= 2 ? parts : [];
  return { industry: spaced(industry), sub: spaced(sub), action: spaced(action), shot, words };
}

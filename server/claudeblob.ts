// Claude edit's private files on the website: the project's private Blob store, the one the login lock uses. Preview and live share them, so there is
// one set of instructions and one monthly limit. claude/kit.json: the instructions. claude/mine.json: what the user taught it, and what was spent.
import type { Kit, Learned, Store } from '../src/lib/claudeserver.ts';

interface Mine { learned: Learned[]; spent: Record<string, number> }
/** Reads and writes one private file. write says false when someone else wrote since the read. */
export interface Files { read(path: string): Promise<{ text: string; tag: string } | null>; write(path: string, text: string, tag?: string): Promise<boolean> }
const KIT = 'claude/kit.json', MINE = 'claude/mine.json';

export function blobStore(f: Files): Store {
  const mine = async (): Promise<{ m: Mine; tag?: string }> => { const r = await f.read(MINE); return r ? { m: JSON.parse(r.text), tag: r.tag } : { m: { learned: [], spent: {} } }; };
  /** Two edits can end at once: read again and redo the change until nobody wrote in between. */
  const change = async (how: (m: Mine) => void) => {
    for (let i = 0; i < 10; i++) { const { m, tag } = await mine(); how(m); if (await f.write(MINE, JSON.stringify(m), tag)) return; await new Promise((r) => setTimeout(r, 40 * (i + 1) * Math.random())); }
    throw new Error('claude/mine.json is busy');
  };
  return {
    kit: async () => { const r = await f.read(KIT); return r ? (JSON.parse(r.text) as Kit) : null; },
    saveKit: async (k) => { for (let i = 0; i < 5; i++) if (await f.write(KIT, JSON.stringify(k), (await f.read(KIT))?.tag)) return; throw new Error('claude/kit.json is busy'); },
    learned: async () => (await mine()).m.learned,
    teach: (l) => change((m) => { m.learned.push(l); }),
    spent: async (month) => (await mine()).m.spent[month] ?? 0,
    spend: (month, usd) => change((m) => { m.spent[month] = Math.max(0, +((m.spent[month] ?? 0) + usd).toFixed(4)); }),
  };
}

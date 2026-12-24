// Claude edit's private files on this Mac: .agentix/claude (git ignores it). The website will need its own private store.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Kit, Learned, Store } from '../src/lib/claudeserver.ts';

export function fileStore(dir: string): Store {
  const read = (f: string) => readFileSync(join(dir, f), 'utf8').trim(), own = join(dir, 'mine.json');
  const mine = (): { learned: Learned[]; spent: Record<string, number> } => (existsSync(own) ? JSON.parse(readFileSync(own, 'utf8')) : { learned: [], spent: {} });
  const keep = (m: ReturnType<typeof mine>) => { mkdirSync(dir, { recursive: true }); writeFileSync(own + '.new', JSON.stringify(m, null, 1)); renameSync(own + '.new', own); }; // never half a file
  return {
    kit: async (): Promise<Kit | null> => {
      if (!existsSync(join(dir, 'kit.json'))) return null;
      const k = JSON.parse(read('kit.json')) as { packs: Record<string, string>; templates: Record<string, { file: string; tags: string[]; spare: string[] }>; other: Kit['other'] };
      return { core: read('core.md'), other: k.other, packs: Object.fromEntries(Object.entries(k.packs).map(([n, about]) => [n, { about, text: read(`packs/${n}.md`) }])),
        templates: Object.fromEntries(Object.entries(k.templates).map(([id, t]) => [id, { sheet: read(`templates/${t.file}.md`), tags: t.tags, spare: t.spare }])) };
    },
    learned: async () => mine().learned,
    teach: async (l) => { const m = mine(); m.learned.push(l); keep(m); },
    spent: async (month) => mine().spent[month] ?? 0,
    spend: async (month, usd) => { const m = mine(); m.spent[month] = +((m.spent[month] ?? 0) + usd).toFixed(4); keep(m); },
  };
}

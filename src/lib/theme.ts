// Own themes: a look anyone can make, keep in their browser and share as a file. A theme file holds settings only (colours,
// fonts, caption style, layout mix) and every value is checked when it is read, so a file can never carry code. Pure, apart from storage.
import type { CaptionStyleId, LayoutKind } from './packs';
import { CAPTION_STYLES, FONT_LOADS, PACKS } from './packs.ts';
import { MOTIFS, type MotifId } from './looks.ts';
import { STUDY_LAYOUTS } from './layouts.ts';
import type { Template, TemplateLook } from './templates';
import type { Pack } from './packs';

export interface ThemeFile { agentixTheme: 1; name: string; look: TemplateLook }
const LAYOUTS: LayoutKind[] = ['full', 'punch', 'split', 'card', 'circle', 'behind', 'broll', 'arch', 'polaroid', 'band', 'duotone', 'frame', 'sticker', 'float', 'gallery', 'stacked', ...(STUDY_LAYOUTS as LayoutKind[])];
/** The fonts the app has loaded, each with the weights it has. */
export const THEME_FONTS: Record<string, number[]> = FONT_LOADS.reduce<Record<string, number[]>>((m, f) => { const x = f.match(/(\d{3}) 40px "([^"]+)"/); if (x) (m[x[2]] ??= []).includes(+x[1]) || m[x[2]].push(+x[1]); return m; }, {});
export const heaviest = (family: string) => Math.max(...(THEME_FONTS[family] ?? [700]));
const HEX = /^#[0-9a-f]{6}$/i;
const clean = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/[<>{}\\`$]/g, '').replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** Reads a theme file: only known settings with valid values come through. A wrong value is a reason, never a crash. */
export function readTheme(text: string): ThemeFile | string {
  let j: unknown; try { j = JSON.parse(text); } catch { return 'This is not a theme file.'; }
  if (!j || typeof j !== 'object' || (j as { agentixTheme?: unknown }).agentixTheme !== 1) return 'This is not a theme file.';
  const o = j as { name?: unknown; look?: Record<string, unknown> }, l = o.look ?? {}, name = clean(o.name, 40);
  if (!name) return 'The theme has no name.';
  const base = PACKS.find((p) => p.id === l.packId); if (!base) return 'The theme starts from a look this app does not have.';
  const pal = l.palette as Record<string, unknown> | undefined;
  if (!pal || ![pal.bg, pal.ink, pal.accent].every((c) => typeof c === 'string' && HEX.test(c))) return 'The theme needs three colours written like #1A2B3C.';
  const look: TemplateLook = { packId: base.id, palette: { bg: (pal.bg as string).toUpperCase(), ink: (pal.ink as string).toUpperCase(), accent: (pal.accent as string).toUpperCase() } };
  if (CAPTION_STYLES.some((c) => c.id === l.capStyle)) look.capStyle = l.capStyle as CaptionStyleId;
  if (MOTIFS.some((m) => m.id === l.motif)) look.motif = l.motif as MotifId;
  const f = l.fonts as Record<string, unknown> | undefined, fonts = { display: typeof f?.display === 'string' && THEME_FONTS[f.display] ? f.display : undefined, caption: typeof f?.caption === 'string' && THEME_FONTS[f.caption] ? f.caption : undefined };
  if (fonts.display || fonts.caption) look.fonts = Object.fromEntries(Object.entries(fonts).filter(([, v]) => v)) as TemplateLook['fonts'];
  if (l.layouts && typeof l.layouts === 'object') {
    const mix = Object.fromEntries(Object.entries(l.layouts as Record<string, unknown>).filter(([k, v]) => LAYOUTS.includes(k as LayoutKind) && typeof v === 'number' && v > 0 && v <= 10)) as TemplateLook['layouts'];
    if (Object.keys(mix!).length) look.layouts = mix;
  }
  return { agentixTheme: 1, name, look };
}
export const writeTheme = (t: ThemeFile) => JSON.stringify(t, null, 2) + '\n';
export const themeTemplate = (t: ThemeFile, id: string): Template => ({ id, name: t.name, group: 'My themes', family: 'mine', aspects: ['9:16', '4:5', '16:9', '1:1'], look: t.look, previews: {} });

/** A StyleRef STYLE.md (or any style notes): its colours and fonts become a theme on the given look. Read offline; null when it has no colours. */
export function fromStyleMd(text: string, name: string, packId: string): ThemeFile | null {
  // each colour with the words just before it on its line ("Background | #F7F3EE", "--bg: #101014;"), or after it ("#F7F3EE background")
  const pairs = [...text.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map((m) => { const before = text.slice(0, m.index).split(/[\n;{]/).at(-1)!, after = text.slice(m.index! + m[0].length).split(/[\n;,]/)[0]; return { line: (/[a-z]/i.test(before.replace(/[|:\-*\s]/g, '')) ? before : after).toLowerCase(), hex: grow(m[0]) }; });
  if (!pairs.length) return null;
  const by = (re: RegExp) => pairs.find((p) => re.test(p.line))?.hex;
  const all = [...new Set(pairs.map((p) => p.hex))], light = (h: string) => lumOf(h), sat = (h: string) => { const [r, g, b] = rgbOf(h); return Math.max(r, g, b) - Math.min(r, g, b); };
  const bg = by(/background|\bbg\b|surface|canvas|paper|base/) ?? [...all].sort((a, b) => light(b) - light(a))[0];
  const ink = by(/\btext\b|foreground|\bink\b|\bfg\b|body copy|on[- ]background/) ?? [...all].sort((a, b) => Math.abs(light(b) - light(bg)) - Math.abs(light(a) - light(bg)))[0];
  const accent = by(/accent|primary|brand|highlight|\bcta\b|action/) ?? [...all].filter((h) => h !== bg && h !== ink).sort((a, b) => sat(b) - sat(a))[0] ?? ink;
  const fam = (re: RegExp) => { for (const m of text.matchAll(re)) { const f = pickFont(m[1]); if (f) return f; } return undefined; };
  const display = fam(/(?:display|heading|headline|title)s?[^\n:]*[:|]\s*["'`*]*([^"'`*\n,|;]+)/gi) ?? fam(/font-family\s*:\s*["']?([^"',;\n]+)/gi);
  const caption = fam(/(?:body|caption|text|paragraph|ui)\s*(?:font|type|typeface)?[^\n:]*[:|]\s*["'`*]*([^"'`*\n,|;]+)/gi);
  const t = readTheme(JSON.stringify({ agentixTheme: 1, name, look: { packId, palette: { bg, ink, accent }, fonts: { display, caption } } }));
  return typeof t === 'string' ? null : t;
}
const grow = (h: string) => (h.length === 4 ? '#' + [...h.slice(1)].map((c) => c + c).join('') : h).toUpperCase();
const rgbOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lumOf = (h: string) => { const [r, g, b] = rgbOf(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** A font name from the notes as one the app has: the same family, else the closest kind. */
function pickFont(raw: string): string | undefined {
  const s = raw.trim().replace(/\s+(?:\d{3}|bold|regular|medium|semibold|black|italic)\b.*$/i, '').toLowerCase();
  if (!s || s.length > 40) return undefined;
  const same = Object.keys(THEME_FONTS).find((f) => f.toLowerCase() === s); if (same) return same;
  if (/mono|code|courier/.test(s)) return 'JetBrains Mono';
  if (/condensed|compressed|impact|anton|bebas|league gothic/.test(s)) return 'Anton';
  if (/serif|garamond|playfair|times|georgia|didot|bodoni|merriweather|lora/.test(s) && !/sans/.test(s)) return 'DM Serif Display';
  if (/hand|script|marker|brush/.test(s)) return 'Caveat';
  if (/round|nunito|quicksand|baloo/.test(s)) return 'Fredoka';
  if (/inter|helvetica|arial|sf pro|roboto|sans|grotesk|neue|system/.test(s)) return /grotesk/.test(s) ? 'Space Grotesk' : 'Geist';
  return undefined;
}

// ---- storage: in this browser only ----
const KEY = 'my-themes';
export async function loadThemes(): Promise<Template[]> {
  const { get } = await import('idb-keyval');
  const list = ((await get(KEY)) as { id: string; file: string }[] | undefined) ?? [];
  return list.flatMap((x) => { const t = readTheme(x.file); return typeof t === 'string' ? [] : [themeTemplate(t, x.id)]; });
}
export async function saveTheme(t: ThemeFile, id = 'mine-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)): Promise<string> {
  const { get, set } = await import('idb-keyval');
  const list = ((await get(KEY)) as { id: string; file: string }[] | undefined) ?? [];
  await set(KEY, [...list.filter((x) => x.id !== id), { id, file: writeTheme(t) }]);
  return id;
}
export async function deleteTheme(id: string): Promise<void> {
  const { get, set } = await import('idb-keyval');
  await set(KEY, (((await get(KEY)) as { id: string; file: string }[] | undefined) ?? []).filter((x) => x.id !== id));
}

/** A look in an own theme's fonts: titles and graphics in the display font, captions in the caption font, each at its heaviest loaded weight. */
export function withFonts(p: Pack, f: TemplateLook['fonts']): Pack {
  if (!f) return p;
  return { ...p, ...(f.display && THEME_FONTS[f.display] && { display: f.display, displayWeight: heaviest(f.display) }), ...(f.caption && THEME_FONTS[f.caption] && { caption: f.caption, captionWeight: heaviest(f.caption) }) };
}

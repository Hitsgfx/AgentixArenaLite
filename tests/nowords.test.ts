// A video shows only words that were said or typed: no topic labels, shot numbers or stock phrases from the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (spec.startsWith('.') && !/\.\w+$/.test(spec)) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});

const drawn: string[] = [];
const any: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'width' || k === 'height' ? 100 : any), apply: () => any });
const canvas: any = { width: 1080, height: 1920, style: {}, getContext: () => ctx };
const ctx: any = new Proxy({}, {
  get: (_t, k) => {
    if (k === 'canvas') return canvas;
    if (k === 'measureText') return (s: string) => ({ width: String(s).length * 20, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 2, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 10 });
    if (k === 'globalAlpha') return 1;
    if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    if (k === 'fillText' || k === 'strokeText') return (s: string) => { drawn.push(String(s)); };
    return () => any;
  },
  set: () => true,
});
(globalThis as any).document ??= { createElement: () => canvas, createElementNS: () => ({ setAttribute() {}, getTotalLength: () => 10 }), fonts: { check: () => true, load: async () => [] } };
(globalThis as any).Path2D ??= class { addPath() {} };
(globalThis as any).OffscreenCanvas ??= class { width = 1; height = 1; getContext() { return ctx; } };

const { renderFrame } = await import('../src/lib/render.ts');
const { PACKS, CAPTION_STYLES, ASPECTS } = await import('../src/lib/packs.ts');
const { FX } = await import('../src/lib/fx.ts');
const { MOTIFS } = await import('../src/lib/looks.ts');
const { STUDY_LAYOUTS } = await import('../src/lib/layouts.ts');

const SAID = 'Zebras quietly juggle marble but walnut kites drift upward';
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}]/gu, ''), said = letters(SAID);
const words = SAID.split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.35 }));
const LAYOUTS = ['full', 'punch', 'split', 'card', 'circle', 'behind', 'arch', 'polaroid', 'band', 'duotone', 'frame', 'sticker', 'float', 'gallery', 'stacked', ...STUDY_LAYOUTS];
const MGS = [
  undefined,
  { kind: 'keyword', text: 'marble', sub: 'quietly juggle marble', icon: 'star' }, { kind: 'quote', text: 'Zebras quietly juggle', icon: 'star' },
  { kind: 'cta', text: 'walnut kites drift', icon: 'star' }, { kind: 'list', title: '', items: ['marble', 'walnut'], icon: 'star' },
  { kind: 'word', small: 'quietly', big: 'juggle' }, { kind: 'stat', value: '40%', label: 'marble', icon: 'up' },
];
const pack0 = { ...PACKS[0], subject: 'Qqsubject', name: 'Qqname', grain: 0 };

/** Everything drawn that was not said. Numbers belong only to a stat and to a list's own 1, 2, 3. */
function invented(o: { pack?: any; layout?: string; mg?: any; card?: string; cap?: string; fx?: string[]; shape?: keyof typeof ASPECTS; text?: string; kw?: string; fxText?: any }) {
  const { w: W, h: H } = ASPECTS[o.shape ?? '9:16'], text = o.text ?? SAID;
  const shot = (key: string, outS: number, outE: number) => ({ key, outS, outE, layout: o.layout ?? 'full', auto: 'full', zoom: 1, text, kw: o.kw ?? 'marble', ...(o.mg && { mg: o.mg }), ...(o.card && { card: o.card }), hint: { query: 'qqhint words', prompt: 'qqprompt' } });
  const edit: any = { duration: 8, segs: [], words, hookEnd: 0, shots: [shot('a', 0, 4), shot('b', 4, 8)], caps: [{ outS: 0, outE: 8, words }] };
  drawn.length = 0;
  for (const t of [1, 3, 6, 7.5]) renderFrame(ctx, W, H, { img: { width: 1080, height: 1920 } as any, w: 1080, h: 1920 }, edit, o.pack ?? pack0, { face: { x: 0.5, y: 0.4 }, captions: true, capStyle: (o.cap ?? 'box') as any, t, frameIdx: 0, fx: (o.fx ?? []) as any, fxText: o.fxText });
  const numbers = o.mg?.kind === 'stat' || o.mg?.kind === 'list' || o.card === 'index'; // index = the Numbered list card
  return [...new Set(drawn)].filter((s) => s.split(/\s+/).some((w) => !said.includes(letters(w))) || (!numbers && /\d/.test(s)));
}

test('no layout writes a word or number of its own, in any shape', () => {
  for (const shape of ['9:16', '16:9'] as const) for (const layout of LAYOUTS) for (const mg of MGS) assert.deepEqual(invented({ layout, mg, shape }), [], `${shape} ${layout} ${mg?.kind}`);
  for (const card of ['editorial', 'data', 'stack', 'index', 'object3d', 'lockup']) for (const mg of MGS) assert.deepEqual(invented({ layout: 'card', card, mg }), [], `card ${card} ${mg?.kind}`);
});
test('no caption style or effect writes a word of its own', () => {
  for (const c of CAPTION_STYLES) assert.deepEqual(invented({ cap: c.id }), [], c.id);
  for (const f of FX) for (const layout of ['full', 'poster', 'page']) assert.deepEqual(invented({ fx: [f.id], layout }), [], `${f.id} ${layout}`);
  assert.deepEqual(invented({ fx: ['ticker'], kw: '' }), []);
  assert.deepEqual(invented({ fx: ['cta'], fxText: { cta: 'Typed here' } }), ['Typed here']); // what the user types still shows
});
test('no look\'s background writes words', () => {
  for (const p of PACKS) assert.deepEqual(invented({ pack: { ...p, subject: 'Qqsubject', name: 'Qqname', grain: 0 }, layout: 'polaroid', mg: MGS[1] }).filter((s) => letters(s) || s.length > 3), [], p.id);
  for (const m of MOTIFS) assert.deepEqual(invented({ pack: { ...pack0, motif: m.id }, layout: 'polaroid', mg: MGS[1] }).filter((s) => letters(s) || s.length > 3), [], m.id);
});
test('a shot with no words still draws', () => {
  for (const layout of LAYOUTS) assert.deepEqual(invented({ layout, text: '', kw: '' }), [], layout);
});

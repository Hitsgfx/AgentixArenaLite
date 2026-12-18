// I1 / R44: hand B-roll draws through renderFrame's `under` hook, before the captions; text items still draw after them.
// render.ts uses extension-less imports (Vite), so a resolve hook adds '.ts' for this file only.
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

const { renderFrame } = await import('../src/lib/render.ts');
const { drawOverlays } = await import('../src/lib/overlay.ts');
const { buildEdit } = await import('../src/lib/style.ts');
const { PACKS } = await import('../src/lib/packs.ts');

/** A ctx that logs calls (with their first string / sentinel argument) and answers every read with something usable. */
function spy() {
  const log: string[] = [];
  const any: any = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'width' ? 100 : any),
    apply: () => any,
  });
  const ctx = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'canvas') return { width: 1080, height: 1920 };
      if (k === 'measureText') return () => ({ width: 50, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 2 });
      if (k === 'globalAlpha') return 1;
      return (...a: unknown[]) => { log.push(`${String(k)}:${typeof a[0] === 'string' ? a[0] : (a[0] as any)?.tag ?? ''}`); return any; };
    },
    set: () => true,
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}

const words = 'Most people waste money every single month'.split(' ').map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4, i }));
const pack = { ...PACKS[0], grain: 0 };
const edit = buildEdit(words, 4, pack, 1, {});
const shot = edit.shots.find((s) => s.layout === 'full' && !s.mg) ?? edit.shots[0];
const tl = {
  version: 1 as const, shotEdits: {}, tracks: [
    { id: 'b', kind: 'broll' as const, name: 'B-roll', muted: false, hidden: false, locked: false, items: [{ id: 'hb', start: 0, end: 4, asset: { kind: 'local' as const, id: 'clip' }, props: { mode: 'full' } }] },
    { id: 't', kind: 'text' as const, name: 'Text', muted: false, hidden: false, locked: false, items: [{ id: 'ht', start: 0, end: 4, props: { text: 'HANDTEXT' } }] },
  ],
};
const oc = { frame: () => ({ img: { tag: 'BROLL' } as unknown as CanvasImageSource, w: 1920, h: 1080 }), pack, capStyle: 'box' as const };

test('I1: hand B-roll draws before the caption; hand text draws after it', () => {
  const t = edit.caps[0].outS + 0.05;
  const { ctx, log } = spy();
  renderFrame(ctx, 1080, 1920, null, { ...edit, shots: edit.shots.map((s) => (s === shot ? { ...s, mg: undefined } : s)) }, pack, {
    face: { x: 0.5, y: 0.4 }, captions: true, capStyle: 'box', t, frameIdx: 0,
    under: (c) => drawOverlays(c, 1080, 1920, tl, t, oc, ['broll', 'media']),
  });
  drawOverlays(ctx, 1080, 1920, tl, t, oc, ['text']);
  const broll = log.indexOf('drawImage:BROLL');
  const cap = log.findIndex((x) => x.startsWith('fillText:') && x !== 'fillText:HANDTEXT');
  const text = log.indexOf('fillText:HANDTEXT');
  assert.ok(broll >= 0, 'the B-roll frame is drawn');
  assert.ok(cap >= 0, 'a caption is drawn');
  assert.ok(broll < cap, `B-roll (${broll}) before the caption (${cap})`);
  assert.ok(text > cap, 'hand text after the caption');
});

test('I1: drawOverlays with no kinds still draws every overlay kind (old callers)', () => {
  const { ctx, log } = spy();
  drawOverlays(ctx, 1080, 1920, tl, 1, oc);
  assert.ok(log.includes('drawImage:BROLL') && log.includes('fillText:HANDTEXT'));
});

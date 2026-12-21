import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTheme, writeTheme, fromStyleMd, withFonts, THEME_FONTS } from '../src/lib/theme.ts';
import { packById } from '../src/lib/packs.ts';
import { themeOf } from '../src/lib/smartdraw.ts';
import { contrast } from '../src/lib/basebg.ts';
import { withPalette } from '../src/lib/basebg.ts';

const good = { agentixTheme: 1, name: 'Ocean', look: { packId: 'career', palette: { bg: '#0b1d2a', ink: '#F4F1EA', accent: '#2EC4B6' }, fonts: { display: 'Fraunces', caption: 'Geist' }, capStyle: 'pop', layouts: { split: 2, phone: 1 } } };

test('a theme file round-trips: settings only, colours upper-cased', () => {
  const t = readTheme(JSON.stringify(good));
  assert.ok(typeof t !== 'string');
  assert.deepEqual(readTheme(writeTheme(t)), t);
  assert.equal(t.look.palette!.bg, '#0B1D2A');
});
test('a theme file can never carry code or unknown values: they are dropped or refused', () => {
  assert.equal(typeof readTheme('not json'), 'string');
  assert.equal(typeof readTheme(JSON.stringify({ ...good, agentixTheme: 2 })), 'string');
  assert.equal(typeof readTheme(JSON.stringify({ ...good, look: { ...good.look, palette: { bg: 'red', ink: '#000000', accent: '#111111' } } })), 'string');
  assert.equal(typeof readTheme(JSON.stringify({ ...good, look: { ...good.look, packId: 'nope' } })), 'string');
  const t = readTheme(JSON.stringify({ ...good, name: '<script>alert(1)</script>Sea', onload: 'x', look: { ...good.look, fonts: { display: 'Evil" font', caption: 'Geist' }, capStyle: 'js', layouts: { split: 2, hack: 3, phone: 99 }, script: 'x' } }));
  assert.ok(typeof t !== 'string');
  assert.equal(t.name, 'scriptalert(1)/scriptSea');
  assert.deepEqual(t.look.fonts, { caption: 'Geist' });
  assert.equal(t.look.capStyle, undefined);
  assert.deepEqual(t.look.layouts, { split: 2 });
  assert.deepEqual(Object.keys(t).sort(), ['agentixTheme', 'look', 'name']);
});
test('a StyleRef STYLE.md becomes a theme: labelled colours, fonts mapped to the app\'s own', () => {
  const md = `# Style: Calm Studio\n## Colors\n| Role | Hex |\n|---|---|\n| Background | #F7F3EE |\n| Text | #1C1B1A |\n| Primary accent | #D9480F |\n| Muted | #8A8580 |\n## Typography\n- Heading font: Playfair Display, 700\n- Body font: Inter`;
  const t = fromStyleMd(md, 'Calm Studio', 'career')!;
  assert.deepEqual(t.look.palette, { bg: '#F7F3EE', ink: '#1C1B1A', accent: '#D9480F' });
  assert.deepEqual(t.look.fonts, { display: 'DM Serif Display', caption: 'Geist' });
  assert.equal(fromStyleMd('no colours here', 'x', 'career'), null);
  const css = fromStyleMd(':root { --bg: #101014; --fg: #fafafa; --accent: #FFD60A; }\nfont-family: "Space Grotesk";', 'Night', 'career')!;
  assert.deepEqual(css.look.palette, { bg: '#101014', ink: '#FAFAFA', accent: '#FFD60A' });
  assert.equal(css.look.fonts?.display, 'Space Grotesk');
});
test('a theme\'s fonts are used at a weight the app has; card text reads on a light and a dark theme', () => {
  const p = withFonts(packById('career'), { display: 'Anton', caption: 'Fraunces' });
  assert.equal(p.display, 'Anton'); assert.ok(THEME_FONTS.Anton.includes(p.displayWeight));
  for (const pal of [{ bg: '#FFFFFF', ink: '#111111', accent: '#FFE600' }, { bg: '#0A0A0A', ink: '#F5F5F5', accent: '#1E3AFF' }]) {
    const T = themeOf(withPalette(packById('career'), pal));
    assert.ok(contrast(T.ink, T.card) >= 4.5, JSON.stringify(T)); assert.ok(contrast(T.on, T.accent) >= 3, JSON.stringify(T));
  }
});

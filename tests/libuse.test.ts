import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useAction, useBlocked, userSfxTimes, sfxPlaceTime } from '../src/lib/libuse.ts';

test('useAction routes every tab', () => {
  assert.equal(useAction('broll', false), 'broll');
  assert.equal(useAction('stock', false), 'broll');
  assert.equal(useAction('music', false), 'music');
  assert.equal(useAction('sfx', false), 'sfx');
  assert.equal(useAction('backgrounds', true), 'bg');
  assert.equal(useAction('backgrounds', false), 'canvas');
  assert.equal(useAction('lower', false), 'download');
  assert.equal(useAction('templates', false), 'open');
});
test('useBlocked by stage', () => {
  assert.equal(useBlocked('drop'), 'Open a video first');
  assert.equal(useBlocked('working'), 'Wait for this video to finish');
  assert.equal(useBlocked('editor'), null);
});
test('userSfxTimes sorts and drops out-of-range', () => {
  assert.deepEqual(userSfxTimes([{ t: 5 }, { t: 1 }, { t: 99 }], 10), [1, 5]);
});
test('sfxPlaceTime clamps into the range userSfxTimes keeps', () => {
  const d = 30;
  for (const now of [d, d + 5, -1, d - 0.05, 12]) {
    const t = sfxPlaceTime(now, d);
    assert.deepEqual(userSfxTimes([{ t }], d), [t], `now=${now}`);
  }
  assert.equal(sfxPlaceTime(d, d), d - 0.05);
  assert.equal(sfxPlaceTime(d + 5, d), d - 0.05);
  assert.equal(sfxPlaceTime(-1, d), 0);
  assert.equal(sfxPlaceTime(d - 0.05, d), d - 0.05);
  assert.equal(sfxPlaceTime(12, d), 12);
});

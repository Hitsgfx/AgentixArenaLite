import { test } from 'node:test';
import assert from 'node:assert/strict';
import { soundOn, SOUND_DEFAULT } from '../src/lib/sound.ts';

test('soundOn counts user SFX', () => {
  assert.equal(soundOn({ ...SOUND_DEFAULT, music: 'off', sfx: [] }, 1), true);
  assert.equal(soundOn({ ...SOUND_DEFAULT, music: 'off', sfx: [] }, 0), false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateFromStatus, DRIVE_COPY, cacheFresh, shouldCache, tokenValid, cachedFor } from '../src/lib/drivecore.ts';

test('stateFromStatus maps statuses', () => {
  assert.equal(stateFromStatus(401, false), 'expired');
  assert.equal(stateFromStatus(403, false), 'outsider');
  assert.equal(stateFromStatus(404, false), 'outsider');
  assert.equal(stateFromStatus(200, false), 'outsider');
  assert.equal(stateFromStatus(200, true), 'ok');
  assert.equal(stateFromStatus(500, true), 'error');
});

test('copy', () => {
  assert.equal(DRIVE_COPY.outsider, "Your Google account can't see the team library.");
  assert.equal(DRIVE_COPY.expired, 'Drive connection expired — Reconnect Drive');
  assert.equal(DRIVE_COPY.disconnected, 'Connect your library: paste a Google Drive folder link.');
  assert.equal(DRIVE_COPY.error, "Couldn't reach Google Drive. Try again.");
});

test('cacheFresh / shouldCache / tokenValid', () => {
  assert.equal(cacheFresh(undefined, 'x'), false);
  assert.equal(cacheFresh({ modifiedTime: 'a' }, 'a'), true);
  assert.equal(cacheFresh({ modifiedTime: 'a' }, 'b'), false);
  assert.equal(shouldCache(150e6), true);
  assert.equal(shouldCache(250e6), false);
  assert.equal(tokenValid({ token: 't', exp: 1000_000 }, 1000_000 - 30_000), false);
  assert.equal(tokenValid({ token: 't', exp: 1000_000 }, 1000_000 - 90_000), true);
  assert.equal(tokenValid(null, 0), false);
});

test('403 insufficient scope means not connected, not outsider', () => {
  assert.equal(stateFromStatus(403, false, 'insufficientPermissions'), 'disconnected');
  assert.equal(stateFromStatus(403, false, 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'), 'disconnected');
  assert.equal(stateFromStatus(403, false, 'forbidden'), 'outsider');
  assert.equal(stateFromStatus(403, false), 'outsider');
});

test('403 for a setup slip or a rate limit is an error, not outsider', () => {
  for (const r of ['accessNotConfigured', 'userRateLimitExceeded', 'rateLimitExceeded', 'dailyLimitExceeded', 'SERVICE_DISABLED', 'RATE_LIMIT_EXCEEDED']) {
    assert.equal(stateFromStatus(403, false, r), 'error', r);
  }
  assert.equal(stateFromStatus(403, false, 'insufficientPermissions'), 'disconnected');
  assert.equal(stateFromStatus(403, false, 'forbidden'), 'outsider');
  assert.equal(stateFromStatus(404, false, 'notFound'), 'outsider');
});

test('cachedFor: the library cache belongs to the user who wrote it', () => {
  assert.equal(cachedFor({ uid: 'u1' }, 'u1'), true);
  assert.equal(cachedFor({ uid: 'u1' }, 'u2'), false);
  assert.equal(cachedFor({}, 'u1'), false); // old entry with no owner
  assert.equal(cachedFor(undefined, 'u1'), false);
  assert.equal(cachedFor({ uid: 'u1' }, null), false);
});

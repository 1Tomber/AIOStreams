import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Load the core entry point first; config.ts and the services import each other.
await import('../index.js');
const { initDb, closeDb, getDb } = await import('../db/index.js');
const {
  PIN_AFTER_MS,
  pinFirst,
  pinVersion,
  pinnedVersion,
  resetPendingVersions,
  versionKeysOf,
  versionProgressed,
  versionStarted,
} = await import('./versions.js');

const packA = {
  bingeGroup: 'net.c38.aio|aaaa|2160p|WEB-DL|GRPA',
  resolution: '2160p',
  quality: 'WEB-DL',
  releaseGroup: 'GRPA',
};
const packB = {
  bingeGroup: 'net.c38.aio|bbbb|1080p|BluRay|GRPB',
  resolution: '1080p',
  quality: 'BluRay',
  releaseGroup: 'GRPB',
};
const keysOf = (s: typeof packA) => versionKeysOf(s);

describe('c38 version memory: order', () => {
  it('keys are fingerprints, never the bingeGroup or hash itself', () => {
    const k = versionKeysOf(packA);
    assert.match(k.exact ?? '', /^[0-9a-f]{32}$/);
    assert.match(k.release ?? '', /^[0-9a-f]{32}$/);
    assert.ok(!JSON.stringify(k).includes('aaaa'));
    assert.notEqual(k.exact, versionKeysOf(packB).exact);
    assert.deepEqual(versionKeysOf({}), {});
  });

  it('puts the pinned pack first and keeps the rest in place', () => {
    const list = [packB, { ...packB, bingeGroup: 'x' }, packA];
    const out = pinFirst(list, keysOf, versionKeysOf(packA));
    assert.deepEqual(out, [packA, packB, list[1]]);
  });

  it('a pack listed again in the next season (multi-season) stays first', () => {
    const s2 = [packB, packA];
    assert.equal(pinFirst(s2, keysOf, versionKeysOf(packA))[0], packA);
  });

  it('falls back to the same release when the pack itself is not listed', () => {
    const nextSeasonOfA = {
      ...packA,
      bingeGroup: 'net.c38.aio|cccc|2160p|WEB-DL|GRPA',
    };
    const out = pinFirst([packB, nextSeasonOfA], keysOf, versionKeysOf(packA));
    assert.equal(out[0], nextSeasonOfA);
  });

  it('marks only the very version played last, also when it is already first or alone', () => {
    const pin = versionKeysOf(packA);
    assert.equal(pinVersion([packA, packB], keysOf, pin).last, packA);
    assert.equal(pinVersion([packA], keysOf, pin).last, packA);
    const sameRelease = {
      ...packA,
      bingeGroup: 'net.c38.aio|cccc|2160p|WEB-DL|GRPA',
    };
    const r = pinVersion([packB, sameRelease], keysOf, pin);
    assert.equal(r.items[0], sameRelease, 'the release fallback goes first');
    assert.equal(r.last, undefined, 'but without the badge');
  });

  it('leaves the order alone without a pin or a match', () => {
    const list = [packB, packA];
    assert.deepEqual(pinFirst(list, keysOf, null), list);
    const other = versionKeysOf({ bingeGroup: 'none', releaseGroup: 'NONE' });
    assert.deepEqual(pinFirst(list, keysOf, other), list);
  });
});

describe('c38 version memory: when a play counts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c38-versions-'));
  const scope = { uuid: 'u-1', profile: 'p-1' };
  const kids = { uuid: 'u-1', profile: 'p-kid' };
  const series = 'tv:tt0000001';
  const ep = (e: number) => `${series}:1:${e}`;

  before(async () => {
    await initDb(`sqlite://${path.join(dir, 'db.sqlite')}`);
    await getDb().exec(
      `INSERT INTO users (uuid, password_hash, config, config_salt) VALUES ('u-1', 'x', '{}', 's')`
    );
  });
  after(async () => {
    await closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => resetPendingVersions());

  it('a short play that stops does not pin', async () => {
    versionStarted(scope, 's1', {
      seriesKey: series,
      itemKey: ep(1),
      keys: versionKeysOf(packA),
    });
    assert.equal(
      await versionProgressed(scope, 's1', {
        itemKey: ep(1),
        positionMs: 60_000,
      }),
      false
    );
    assert.equal(
      await versionProgressed(scope, 's1', {
        itemKey: ep(1),
        positionMs: 90_000,
        ended: true,
      }),
      false
    );
    assert.equal(await pinnedVersion(scope, series), null);
  });

  it(`pins after ${PIN_AFTER_MS / 60_000} minutes by position, counted from where it started`, async () => {
    versionStarted(scope, 's1', {
      seriesKey: series,
      itemKey: ep(1),
      keys: versionKeysOf(packA),
      fromMs: 5 * 60_000,
    });
    assert.equal(
      await versionProgressed(scope, 's1', {
        itemKey: ep(1),
        positionMs: 5 * 60_000 + PIN_AFTER_MS - 1,
      }),
      false
    );
    assert.equal(
      await versionProgressed(scope, 's1', {
        itemKey: ep(1),
        positionMs: 5 * 60_000 + PIN_AFTER_MS,
      }),
      true
    );
    assert.deepEqual(await pinnedVersion(scope, series), versionKeysOf(packA));
  });

  it('a switch to another pack mid-season replaces the pin once it counts', async () => {
    versionStarted(scope, 's2', {
      seriesKey: series,
      itemKey: ep(4),
      keys: versionKeysOf(packB),
    });
    await versionProgressed(scope, 's2', {
      itemKey: ep(4),
      positionMs: 30_000,
      ended: true,
    });
    assert.deepEqual(
      await pinnedVersion(scope, series),
      versionKeysOf(packA),
      'a short try keeps the old pin'
    );
    versionStarted(scope, 's2', {
      seriesKey: series,
      itemKey: ep(4),
      keys: versionKeysOf(packB),
    });
    assert.equal(
      await versionProgressed(scope, 's2', {
        itemKey: ep(4),
        positionMs: 20 * 60_000,
        played: true,
        ended: true,
      }),
      true
    );
    assert.deepEqual(await pinnedVersion(scope, series), versionKeysOf(packB));
  });

  it('a short episode counts through its played mark', async () => {
    versionStarted(scope, 's3', {
      seriesKey: series,
      itemKey: ep(5),
      keys: versionKeysOf(packA),
    });
    assert.equal(
      await versionProgressed(scope, 's3', {
        itemKey: ep(5),
        positionMs: 4 * 60_000,
        played: true,
        ended: true,
      }),
      true
    );
    assert.deepEqual(await pinnedVersion(scope, series), versionKeysOf(packA));
  });

  it('is per profile: a kid profile has its own pin', async () => {
    assert.equal(await pinnedVersion(kids, series), null);
  });

  it('a tick from another episode does not count for this play', async () => {
    versionStarted(scope, 's4', {
      seriesKey: series,
      itemKey: ep(6),
      keys: versionKeysOf(packB),
    });
    assert.equal(
      await versionProgressed(scope, 's4', {
        itemKey: ep(7),
        positionMs: PIN_AFTER_MS * 2,
      }),
      false
    );
    assert.deepEqual(await pinnedVersion(scope, series), versionKeysOf(packA));
  });
});

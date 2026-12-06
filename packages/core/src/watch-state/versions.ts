import { createHmac } from 'crypto';
import { config as appConfig } from '../config/index.js';
import { WatchVersionRepository } from '../db/repositories/watch-versions.js';
import type { WatchScope } from './types.js';

/**
 * c38: the version a profile last watched of a series goes first in that
 * series' next stream list, in every Jellyfin client.
 *
 * A version is remembered as two keyed fingerprints, never as the bingeGroup
 * or info hash itself: `exact` (the whole bingeGroup, so with autoplay's
 * "matchingFile" on the info hash it names the pack) and `release` (resolution,
 * quality and release group, the fallback when the pack itself isn't listed,
 * e.g. a single-season pack in the next season). A multi-season pack is listed
 * again under the next season's episodes and so stays on top there.
 *
 * It counts once it has played PIN_AFTER_MS by position, or the episode was
 * marked played, so a pack that breaks early doesn't stick. The latest such
 * play replaces the pin, a switch to another pack mid-season included.
 */
export const PIN_AFTER_MS = 10 * 60_000;

export interface VersionKeys {
  exact?: string;
  release?: string;
}

export interface VersionFacts {
  bingeGroup?: string | null;
  resolution?: string | null;
  quality?: string | null;
  releaseGroup?: string | null;
}

function fingerprint(kind: string, value: string): string {
  return createHmac('sha256', appConfig.bootstrap.secretKey)
    .update(`c38-version|${kind}|${value}`)
    .digest('hex')
    .slice(0, 32);
}

export function versionKeysOf(facts: VersionFacts): VersionKeys {
  const keys: VersionKeys = {};
  if (facts.bingeGroup) keys.exact = fingerprint('exact', facts.bingeGroup);
  // A release group alone names a version; resolution and quality narrow it.
  if (facts.releaseGroup)
    keys.release = fingerprint(
      'release',
      [facts.resolution ?? '', facts.quality ?? '', facts.releaseGroup]
        .join('|')
        .toLowerCase()
    );
  return keys;
}

/**
 * The pinned version first, else the first one of its release, else the
 * order as it was. Stable: everything else keeps its place.
 */
export function pinFirst<T>(
  items: readonly T[],
  keysOf: (item: T, index: number) => VersionKeys,
  pin: VersionKeys | null | undefined
): T[] {
  return pinVersion(items, keysOf, pin).items;
}

/** The badge in front of the version's name (Tom: "in front of everything"). */
export const LAST_PLAYED_BADGE = '▶ Zuletzt gespielt';

/**
 * As pinFirst, and `last`: the very version played last (an exact match),
 * which gets the badge. A release fallback goes first without it.
 */
export function pinVersion<T>(
  items: readonly T[],
  keysOf: (item: T, index: number) => VersionKeys,
  pin: VersionKeys | null | undefined
): { items: T[]; last?: T } {
  if (!pin || (!pin.exact && !pin.release) || !items.length)
    return { items: [...items] };
  const keys = items.map((item, i) => keysOf(item, i));
  const exact = pin.exact ? keys.findIndex((k) => k.exact === pin.exact) : -1;
  const at =
    exact >= 0
      ? exact
      : pin.release
        ? keys.findIndex((k) => k.release === pin.release)
        : -1;
  const last = exact >= 0 ? items[exact] : undefined;
  if (at <= 0) return { items: [...items], last };
  return {
    items: [items[at], ...items.slice(0, at), ...items.slice(at + 1)],
    last,
  };
}

interface Pending {
  seriesKey: string;
  itemKey: string;
  keys: VersionKeys;
  fromMs: number;
  at: number;
}

/* A started play waits here until it counts; lost on a restart, which only
 * means that one play doesn't pin. */
const pending = new Map<string, Pending>();
const PENDING_MAX = 2_000;
const PENDING_TTL_MS = 12 * 60 * 60_000;

function pendingKey(scope: WatchScope, sessionKey: string): string {
  return `${scope.uuid}|${scope.profile}|${sessionKey}`;
}

function sweep(now: number): void {
  if (pending.size < PENDING_MAX) return;
  for (const [k, p] of pending)
    if (now - p.at > PENDING_TTL_MS || pending.size >= PENDING_MAX)
      pending.delete(k);
}

/** A play of a series episode started with this version. */
export function versionStarted(
  scope: WatchScope,
  sessionKey: string,
  play: {
    seriesKey: string;
    itemKey: string;
    keys: VersionKeys;
    fromMs?: number;
  },
  now = Date.now()
): void {
  const key = pendingKey(scope, sessionKey);
  if (!play.keys.exact && !play.keys.release) {
    pending.delete(key);
    return;
  }
  sweep(now);
  pending.set(key, {
    seriesKey: play.seriesKey,
    itemKey: play.itemKey,
    keys: play.keys,
    fromMs: Math.max(0, play.fromMs ?? 0),
    at: now,
  });
}

/**
 * The play moved on (`ended` on its stop). Pins once it counts; a stop that
 * didn't count forgets it.
 */
export async function versionProgressed(
  scope: WatchScope,
  sessionKey: string,
  play: {
    itemKey: string;
    positionMs?: number;
    played?: boolean;
    ended?: boolean;
  },
  now = Date.now()
): Promise<boolean> {
  const key = pendingKey(scope, sessionKey);
  const p = pending.get(key);
  if (!p || p.itemKey !== play.itemKey) {
    if (p && play.ended) pending.delete(key);
    return false;
  }
  const counts =
    !!play.played || (play.positionMs ?? 0) - p.fromMs >= PIN_AFTER_MS;
  if (!counts) {
    if (play.ended) pending.delete(key);
    return false;
  }
  pending.delete(key);
  await WatchVersionRepository.set(scope, p.seriesKey, p.keys, now);
  return true;
}

export async function pinnedVersion(
  scope: WatchScope,
  seriesKey: string | null | undefined
): Promise<VersionKeys | null> {
  if (!seriesKey) return null;
  return WatchVersionRepository.get(scope, seriesKey);
}

/** For tests. */
export function resetPendingVersions(): void {
  pending.clear();
}

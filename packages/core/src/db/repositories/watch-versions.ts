import { getDb } from '../db.js';
import type { DbDriver } from '../driver/types.js';
import { sql } from '../sql.js';
import type { WatchScope } from '../../watch-state/types.js';
import type { VersionKeys } from '../../watch-state/versions.js';

/* c38: the version a profile last watched of each series, as keyed
 * fingerprints only (watch-state/versions.ts). One row per series, replaced by
 * the next play that counts; gone with the user. */
interface DbRow {
  exact_key: string | null;
  release_key: string | null;
  [k: string]: unknown;
}

export class WatchVersionRepository {
  static async get(
    scope: WatchScope,
    seriesKey: string,
    db: DbDriver = getDb()
  ): Promise<VersionKeys | null> {
    const rows = await db.query<DbRow>(
      sql`SELECT exact_key, release_key FROM watch_versions
           WHERE uuid = ${scope.uuid} AND persona = ${scope.profile}
             AND series_key = ${seriesKey}`
    );
    const r = rows[0];
    if (!r || (!r.exact_key && !r.release_key)) return null;
    return {
      exact: r.exact_key ?? undefined,
      release: r.release_key ?? undefined,
    };
  }

  static async set(
    scope: WatchScope,
    seriesKey: string,
    keys: VersionKeys,
    at: number,
    db: DbDriver = getDb()
  ): Promise<void> {
    await db.exec(
      sql`INSERT INTO watch_versions
            (uuid, persona, series_key, exact_key, release_key, updated_at)
          VALUES (${scope.uuid}, ${scope.profile}, ${seriesKey},
                  ${keys.exact ?? null}, ${keys.release ?? null}, ${at})
          ON CONFLICT (uuid, persona, series_key) DO UPDATE SET
            exact_key = EXCLUDED.exact_key,
            release_key = EXCLUDED.release_key,
            updated_at = EXCLUDED.updated_at`
    );
  }
}

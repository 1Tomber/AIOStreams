import type { Migration } from './types.js';

/* c38 (patch 0010): ids from 9000 up, so upstream's own numbers never meet ours.
 * An older image ignores the table. */
const ddl = (big: string) => `
      CREATE TABLE IF NOT EXISTS watch_versions (
        uuid        TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
        persona     TEXT NOT NULL DEFAULT '',
        series_key  TEXT NOT NULL,
        exact_key   TEXT,
        release_key TEXT,
        updated_at  ${big} NOT NULL DEFAULT 0,
        PRIMARY KEY (uuid, persona, series_key)
      );
`;

export const c38WatchVersions: Migration = {
  id: 9010,
  name: 'c38_watch_versions',
  up: { sqlite: ddl('INTEGER'), postgres: ddl('BIGINT') },
};

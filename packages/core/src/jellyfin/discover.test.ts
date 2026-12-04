import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// Load the core entry point first; config.ts and the services import each other.
await import('../index.js');
const { buildExtras, discoverOnly } = await import('./library.js');
const { DISCOVER_VIEW_ID, decodeItemId, encodeItemId, viewId } =
  await import('./ids.js');
const { asDiscoverFolder, buildDiscoverView, buildView } =
  await import('./dto.js');

const ctx = {
  serverId: 's',
  userId: 'u',
  uuid: 'x',
  listVersions: false,
  markUnaired: false,
};
const genre = (isRequired: boolean, options = ['None']) => [
  { name: 'genre', isRequired, options },
];

describe('the Discover library (JELLYFIN_DISCOVER_FOLDER)', () => {
  const userData = {
    catalogModifications: [
      { id: 'a.netflix', type: 'series', onlyOnDiscover: true },
      { id: 'a.top', type: 'movie', onlyOnDiscover: false },
      { id: 'a.cannot', type: 'movie', onlyOnDiscover: true },
    ],
  } as never;

  it('takes the catalogs shown only on Discover, as AIOStreams applied it', () => {
    const inFolder = discoverOnly(userData, 'Entdecken');
    assert.equal(
      discoverOnly(
        userData,
        ''
      )({
        id: 'a.netflix',
        type: 'series',
        name: 'N',
        extra: genre(true),
      } as never),
      false
    );
    assert.equal(
      inFolder({
        id: 'a.netflix',
        type: 'series',
        name: 'N',
        extra: genre(true),
      } as never),
      true
    );
    assert.equal(
      inFolder({
        id: 'a.netflix',
        type: 'movie',
        name: 'N',
        extra: genre(true),
      } as never),
      false
    );
    assert.equal(
      inFolder({ id: 'a.top', type: 'movie', name: 'T' } as never),
      false
    );
    // onlyOnDiscover asked for, but not applicable (no required genre): stays a library.
    assert.equal(
      inFolder({
        id: 'a.cannot',
        type: 'movie',
        name: 'C',
        extra: genre(false),
      } as never),
      false
    );
  });

  it('has an id of its own that decodes back, and its folders keep their catalog ids', async () => {
    assert.equal(encodeItemId({ k: 'discover' }), DISCOVER_VIEW_ID);
    assert.deepEqual(await decodeItemId(DISCOVER_VIEW_ID), {
      kind: 'descriptor',
      descriptor: { k: 'discover' },
    });
    const root = buildDiscoverView(ctx as never, 'Entdecken', 2);
    assert.equal(root.Id, DISCOVER_VIEW_ID);
    assert.equal(root.Name, 'Entdecken');
    assert.equal(root.CollectionType, 'folders');
    const folder = asDiscoverFolder(
      buildView(
        ctx as never,
        { id: 'a.netflix', type: 'series', name: 'Netflix' } as never,
        'tvshows'
      )
    );
    assert.equal(folder.Id, viewId('series', 'a.netflix'));
    assert.equal(folder.Type, 'Folder');
    assert.equal(folder.ParentId, DISCOVER_VIEW_ID);
    assert.equal('CollectionType' in folder, false);
  });

  it("opens a folder with the catalog's own default genre, None, which lists everything", () => {
    const netflix = {
      id: 'a.netflix',
      type: 'series',
      name: 'N',
      extra: [...genre(true), { name: 'skip' }],
    } as never;
    assert.equal(buildExtras(netflix, {}), 'genre=None');
    assert.equal(buildExtras(netflix, { skip: 20 }), 'genre=None&skip=20');
    assert.equal(buildExtras(netflix, { genre: 'Drama' }), 'genre=Drama');
  });
});

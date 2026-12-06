import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// Load the core entry point first; config.ts and the services import each other.
await import('../index.js');
const { default: FileParser } = await import('./file.js');
const { mergeParsedFiles, isMultiSeason } = await import('./merge.js');
const { StreamSelector } = await import('./streamExpression.js');

const parse = (name: string) => FileParser.parse(name);

describe('c38: multi-season packs', () => {
  it('a complete series without season numbers is a pack, a one-season "Complete" is not complete-series', () => {
    const all = parse('Breaking.Bad.Complete.Series.1080p.BluRay-GRP');
    assert.equal(all.seasonPack, true);
    assert.equal(all.completeSeries, true);
    const one = parse('Dark.Season.1.COMPLETE.1080p-GRP');
    assert.equal(one.seasonPack, true);
    assert.equal(one.completeSeries, undefined);
  });

  it('multiSeason() takes several seasons in the file or its folder, or a complete series', async () => {
    const selector = new StreamSelector({ queryType: 'series' });
    const named = (file: string, folder?: string) => {
      const s = (
        selector as never as {
          createTestStream: (o: object) => { parsedFile?: unknown };
        }
      ).createTestStream({ type: 'debrid' });
      s.parsedFile = mergeParsedFiles(
        parse(file),
        folder ? parse(folder) : undefined
      );
      return s;
    };
    const multi = named('Silo.S01-S02.2160p.WEB-DL.DDP5.1.H.265-GRP');
    const inFolder = named(
      'Silo.S01E03.2160p.WEB-DL-GRP.mkv',
      'Silo.S01-S02.2160p.WEB-DL.DDP5.1.H.265-GRP'
    );
    const complete = named(
      'Breaking.Bad.S03E04.1080p.mkv',
      'Breaking.Bad.Complete.Series.1080p.BluRay-GRP'
    );
    const single = named('Silo.S01.2160p.WEB-DL.DDP5.1.H.265-GRP');
    const episode = named('Silo.S02E03.2160p.WEB-DL-GRP');
    const streams = [multi, inFolder, complete, single, episode];
    const out = await selector.select(streams, 'multiSeason(streams)');
    assert.deepEqual(out, [multi, inFolder, complete]);
    const three = await selector.select(streams, 'multiSeason(streams, 3)');
    assert.deepEqual(three, [complete]);
  });

  it('isMultiSeason() backs the packSize sort: several seasons or a complete series', () => {
    assert.equal(isMultiSeason(parse('Silo.S01-S02.2160p-GRP')), true);
    assert.equal(isMultiSeason(parse('Silo.S01.2160p-GRP')), false);
    assert.equal(
      isMultiSeason(parse('Breaking.Bad.Complete.Series.1080p-GRP')),
      true
    );
    assert.equal(isMultiSeason(undefined), false);
  });
});

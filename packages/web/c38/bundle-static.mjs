/**
 * Puts the live server's pictures, scenes and fonts for the c38 look into a standalone build, at the paths they have on
 * the server, for the Android app: node c38/bundle-static.mjs [folder kept between builds]
 * Scenes are checked against the version in their names, and one that is in the kept folder already isn't fetched.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = 'https://aio.c38.net/static/';
const OUT = fileURLToPath(
  new URL('../dist-standalone/static/', import.meta.url)
);
const KEPT = process.argv[2];

const PICTURES = [
  'c38-wordmark.svg',
  'c38-decipher.svg',
  'c38-decipher-still.svg',
  'c38-glow.png',
  'c38-code-qr.svg',
  'c38-code-qr-dark.svg',
  'c38-code-qr-scramble.svg',
  'c38-code-qr-scramble-app.svg',
  'c38-notice-en.svg',
  'c38-notice-en-narrow.svg',
  'c38-notice-de.svg',
  'c38-notice-de-narrow.svg',
].map((name) => `c38/${name}`);

/** What the app's WebFonts.kt names. */
const FONTS = [
  'AtkinsonHyperlegibleNext-Roman-latin.woff2',
  'AtkinsonHyperlegibleNext-Italic-latin.woff2',
  'IBMPlexMono-SemiBold-latin.woff2',
].map((name) => `c38-fonts/${name}`);

const versionOf = (bytes) =>
  createHash('sha256').update(bytes).digest('hex').slice(0, 12);

async function get(path) {
  const r = await fetch(SERVER + path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** `path` with a `?v=` must be that version. */
async function bundle(path) {
  const [name, version] = path.split('?v=');
  const kept = KEPT && version && join(KEPT, name);
  let bytes = kept && (await readFile(kept).catch(() => null));
  if (!bytes || versionOf(bytes) !== version) {
    bytes = await get(path);
    if (version && versionOf(bytes) !== version)
      throw new Error(`${path} is version ${versionOf(bytes)}`);
    if (kept) {
      await mkdir(dirname(kept), { recursive: true });
      await writeFile(kept, bytes);
    }
  }
  const to = join(OUT, name);
  await mkdir(dirname(to), { recursive: true });
  await writeFile(to, bytes);
  return bytes.length;
}

await rm(join(OUT, 'c38'), { recursive: true, force: true });
const list = await get('c38/stage/scenes.json');
const { scenes } = JSON.parse(list);
const queue = [
  ...PICTURES,
  ...FONTS,
  'c38/stage/stickman.css',
  ...scenes.flatMap(({ file, now, qr }) =>
    [file, now, qr].filter(Boolean).map((name) => `c38/stage/${name}`)
  ),
];
let size = 0;
const count = queue.length;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const bytes = await bundle(queue.shift());
      size += bytes;
    }
  })
);
// Last, as it names the scenes there are.
await writeFile(join(OUT, 'c38/stage/scenes.json'), list);
console.log(
  `${scenes.length} scenes, ${count + 1} files, ${(size / 1e6).toFixed(1)} MB`
);

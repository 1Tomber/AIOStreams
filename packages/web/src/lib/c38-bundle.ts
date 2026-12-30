/**
 * c38: the server's pictures that came with the app (c38/bundle-static.mjs puts them in its files), at the paths
 * they have on the server. A scene there is used while the server's own list names the same version of it.
 */
const SCENES = '/static/c38/stage';

let named: Promise<Set<string>> | undefined;

/** The names of the bundled scenes, each with its version, as `scenes.json` has them. */
const bundled = () =>
  (named ??= (async () => {
    // A page a server hosts has no files but that server's.
    if (!__STANDALONE__) return new Set<string>();
    const r = await fetch(`${SCENES}/scenes.json`);
    if (!r.ok) return new Set<string>();
    const { scenes } = (await r.json()) as {
      scenes: { file?: string; now?: string; qr?: string }[];
    };
    const all = scenes.flatMap(({ file, now, qr }) => [file, now, qr]);
    return new Set(all.filter((name) => name !== undefined));
  })().catch(() => new Set<string>()));

/** The app's own copy of a scene, by its name with its version; null where the server's is another or there is none. */
export async function bundledScene(name: string): Promise<Response | null> {
  if (!(await bundled()).has(name)) return null;
  try {
    const r = await fetch(`${SCENES}/${name}`);
    return r.ok ? r : null;
  } catch {
    return null;
  }
}

/** The stage's CSS as it was when the app was built. */
export const bundledStageCss = () => fetch(`${SCENES}/stickman.css`);

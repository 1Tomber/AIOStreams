import { createLive } from '@/lib/live-value';
import { currentHost } from '@/lib/hosts';
import { bundledScene } from '@/lib/c38-bundle';
import { codeShown } from './code-reveal';
import { DrawnStage } from './drawn-stage';
import { readScene } from './scene-player';

/** c38: a scene the stickmen play on the logo, as the server's scenes.json lists it. */
export interface Scene {
  slug: string;
  title?: string;
  fsk?: number;
  /** Grows with every change to it. */
  rev?: number | string | null;
  /** How long one round of it takes. */
  seconds?: number;
  file?: string;
  /** The same scene without the wait at its start. */
  now?: string;
  /** The same scene as the first on Quick Connect, timed to the QR code's reveal. */
  qr?: string;
  /** How long `file` waits before the scene starts. */
  wait?: number;
  /** How long `qr` waits before the scene starts. */
  qrWait?: number;
}

/** The page the stage is on, which picks the first scene's picture. */
export type StagePage = 'quick-connect' | 'user-picker';

/** What one play of a scene shows, and for how long. */
interface Take {
  name: string | undefined;
  ms: number;
}

export interface SceneList {
  /** In the server's order. */
  scenes: Scene[];
  state: 'loading' | 'ready' | 'failed';
}

/**
 * What the app's own renderer takes too long to draw on a TV (SHIELD: 46 to 120 ms a picture, where the others take
 * 15 to 33); one of up-house-lift's pictures even hangs it. A new scene like these is found by its weight.
 */
const TOO_HEAVY = new Set([
  'singin-in-the-rain',
  'spider-man-kiss',
  'up-house-lift',
]);
/** Shapes in a picture, on average: 104, 39 and 35 in those, up to 24 in the others. */
const MOST_SHAPES = 30;

/** What may go into the CSS below as it is. */
const FILE = /^[\w.-]+(\?[\w.=&-]*)?$/;
const FOLDER = '/static/c38/stage';
const DEFAULT_SECONDS = 25;

const durationOf = ({ seconds }: Scene) =>
  (seconds && seconds >= 1 && seconds <= 600 ? seconds : DEFAULT_SECONDS) *
  1000;

const usable = (name: string | undefined) =>
  FILE.test(name ?? '') ? name : undefined;

/** As every scene plays but the first: at once, for its seconds. */
const later = (scene: Scene): Take => ({
  name: usable(scene.now) ?? usable(scene.file),
  ms: durationOf(scene),
});

/**
 * The first scene after the page has loaded plays from the start, waiting for
 * the page as it comes in: on Quick Connect its `qr` picture, on "Who's
 * watching" its `file`, for the wait plus its seconds. Without both, as later.
 */
function first(scene: Scene, page: StagePage): Take {
  const [name, wait] =
    page === 'quick-connect'
      ? [scene.qr, scene.qrWait]
      : [scene.file, scene.wait];
  if (!usable(name) || typeof wait !== 'number' || !(wait >= 0 && wait <= 60))
    return later(scene);
  return { name, ms: durationOf(scene) + wait * 1000 };
}

function shuffled<T>(list: T[]): T[] {
  const all = [...list];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

const after = (list: Scene[], slug: string | null): Scene | undefined =>
  list[(list.findIndex((s) => s.slug === slug) + 1) % list.length];

/** The stage whose scene is on the page, as the next page's comes before the last one's goes. */
let current: Stage | null = null;

/**
 * Plays the scenes on the logo, through the server's CSS: shuffled and one after
 * another, until one is picked, which repeats or plays on in the server's order.
 */
export class Stage {
  readonly list = createLive<SceneList>({ scenes: [], state: 'loading' });
  readonly playing = createLive<string | null>(null);
  readonly continuous = createLive(false);

  private queue: Scene[] = [];
  private picked = false;
  private since = 0;
  private lasts = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private image: string | null = null;
  /** Grows with every scene put on, so one that loads late doesn't replace a later one. */
  private put = 0;
  private asked = 0;
  private over = false;
  /** In the app's own renderer, which shows an SVG file as a still picture, the page draws the scenes itself. */
  private readonly drawn: DrawnStage | null;

  /** The page draws the code's reveal as well (code-reveal.tsx), which comes first. */
  private readonly waits = () =>
    this.page === 'quick-connect' && !codeShown.get();

  constructor(
    private readonly server: string,
    private readonly page: StagePage
  ) {
    current = this;
    this.drawn = currentHost().renderer?.active
      ? new DrawnStage(server, page, this.waits)
      : null;
  }

  async start(): Promise<void> {
    if (this.drawn) codeShown.set(false);
    await Promise.all([this.reload(), this.drawn?.open()]);
    // The server's CSS shows nothing until the start screen has gone.
    while (
      (document.getElementById('splash') || (this.drawn && this.waits())) &&
      !this.over
    )
      await new Promise((done) => setTimeout(done, 50));
    if (this.over || this.picked) return;
    this.queue = shuffled(this.list.get().scenes);
    const opening = this.queue[0];
    void this.play(
      opening,
      opening && !this.drawn ? first(opening, this.page) : undefined
    );
  }

  stop(): void {
    this.over = true;
    clearTimeout(this.timer);
    this.drawn?.close();
    document.removeEventListener('visibilitychange', this.shown);
    if (current === this) {
      current = null;
      const { dataset, style } = document.documentElement;
      delete dataset.c38Scene;
      style.removeProperty('--c38-scene-image');
    }
    this.drop();
  }

  /** The list there is stays until the next one has come. */
  async reload(): Promise<void> {
    const ask = ++this.asked;
    const { scenes } = this.list.get();
    this.list.set({ scenes, state: 'loading' });
    let next: SceneList;
    try {
      const r = await fetch(`${this.server}${FOLDER}/scenes.json`, {
        cache: 'no-cache',
      });
      if (!r.ok) throw new Error();
      const got = (await r.json()) as { scenes?: Scene[] };
      next = {
        scenes: (got.scenes ?? []).filter(
          (s) =>
            /^[\w-]+$/.test(s?.slug ?? '') &&
            !(this.drawn && TOO_HEAVY.has(s.slug))
        ),
        state: 'ready',
      };
    } catch {
      next = { scenes, state: 'failed' };
    }
    if (ask !== this.asked || this.over) return;
    this.list.set(next);
    // The running round keeps its order; what is new joins at its end.
    const bySlug = new Map(next.scenes.map((s) => [s.slug, s]));
    const had = new Set(this.queue.map((s) => s.slug));
    this.queue = [
      ...this.queue.flatMap((s) => bySlug.get(s.slug) ?? []),
      ...(this.queue.length
        ? shuffled(next.scenes.filter((s) => !had.has(s.slug)))
        : []),
    ];
  }

  pick(scene: Scene): void {
    this.picked = true;
    void this.play(scene);
  }

  toggle(): void {
    this.continuous.set(!this.continuous.get());
    if (!this.picked) return;
    clearTimeout(this.timer);
    // One that is still loading sees to it itself.
    if (!this.continuous.get() || !this.lasts) return;
    // At the end of the round it is in.
    const passed = (performance.now() - this.since) % this.lasts;
    this.then(this.lasts - passed);
  }

  private async play(
    scene: Scene | undefined,
    take = scene && later(scene)
  ): Promise<void> {
    clearTimeout(this.timer);
    if (!scene || !take) return;
    const put = ++this.put;
    this.playing.set(scene.slug);
    this.lasts = 0;
    if (this.drawn) return this.draw(this.drawn, scene, take, put);
    const image = await this.load(take.name);
    if (put !== this.put || this.over || current !== this) {
      if (image?.startsWith('blob:')) URL.revokeObjectURL(image);
      return;
    }
    const { dataset, style } = document.documentElement;
    if (image) style.setProperty('--c38-scene-image', `url("${image}")`);
    else style.removeProperty('--c38-scene-image');
    dataset.c38Scene = scene.slug;
    this.drop();
    this.image = image;
    this.began(take);
  }

  private async draw(
    stage: DrawnStage,
    scene: Scene,
    take: Take,
    put: number
  ): Promise<void> {
    const text = await this.file(take.name)
      .then((r) => (r?.ok ? r.text() : null))
      .catch(() => null);
    if (put !== this.put || this.over || current !== this) return;
    const read = text === null ? null : readScene(text);
    const readable = read && read.shapes() <= MOST_SHAPES ? read : null;
    const { dataset } = document.documentElement;
    // Some scenes' CSS puts the logo aside for one of their own.
    if (readable) dataset.c38Scene = scene.slug;
    else delete dataset.c38Scene;
    stage.show(readable);
    this.began(take);
  }

  private began(take: Take): void {
    this.since = performance.now();
    this.lasts = take.ms;
    // One that repeats does so by itself, as every scene's picture loops.
    if (!this.picked || this.continuous.get()) this.then(this.lasts);
  }

  private then(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!document.hidden) return this.next();
      document.addEventListener('visibilitychange', this.shown);
    }, ms);
  }

  private readonly shown = () => {
    if (document.hidden) return;
    document.removeEventListener('visibilitychange', this.shown);
    // It may have been stopped, or another picked, while behind another app.
    if (!this.over && (!this.picked || this.continuous.get())) this.next();
  };

  private next(): void {
    const list = this.picked ? this.list.get().scenes : this.queue;
    void this.play(after(list, this.playing.get()));
  }

  /** The app's own copy where it is the server's. */
  private async file(name: string | undefined): Promise<Response | null> {
    if (!name) return null;
    return (
      (await bundledScene(name)) ?? fetch(`${this.server}${FOLDER}/${name}`)
    );
  }

  /**
   * A copy of its own for every play: a picture shown again at the same address
   * would go on from where its clock has got to.
   */
  private async load(name: string | undefined): Promise<string | null> {
    if (!name) return null;
    const url = `${this.server}${FOLDER}/${name}`;
    try {
      const r = await this.file(name);
      if (!r?.ok) return url;
      const svg = new Blob([await r.blob()], { type: 'image/svg+xml' });
      return URL.createObjectURL(svg);
    } catch {
      return url;
    }
  }

  private drop(): void {
    if (this.image?.startsWith('blob:')) URL.revokeObjectURL(this.image);
    this.image = null;
  }
}

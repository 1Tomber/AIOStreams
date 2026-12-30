/* eslint-disable lingui/no-unlocalized-strings -- c38: SVG and CSS, no text for anyone */
import { bundledStageCss } from '@/lib/c38-bundle';
import type { PlayableScene } from './scene-player';

/** The scenes are made at 30 pictures a second. */
const PICTURE_MS = 1000 / 30;

/** This many pictures left out of the last hundred or so, and the TV is too slow for them. */
const MOST_MISSED = 40;

const WRAPPER = 'div:has(> [data-ui="brand-logo"])';

/**
 * The server's CSS for the stage, for elements in place of the logo wrapper's `::before` and `::after`, whose picture
 * the app's own renderer can't animate. Their place, mask and cut-out stay the server's.
 */
export const forElements = (css: string): string =>
  css
    .replaceAll(`${WRAPPER}::before`, `${WRAPPER} > [data-c38="stage"]`)
    .replaceAll(`${WRAPPER}::after`, `${WRAPPER} > [data-c38="stage-digits"]`)
    .replace(/(^|[\s;{])background(-image)?:[^;}]*;/g, '$1')
    .replace(/(^|[\s;{])content:\s*none\s*;/g, '$1display: none;')
    .replace(/(^|[\s;{])content:\s*""\s*;/g, '$1display: block;');

/** c38: the stage as elements of the page, which draws every picture of a scene itself (scene-player.ts). */
export class DrawnStage {
  private readonly style = document.createElement('style');
  private boxes: { box: HTMLElement; svg: SVGElement; last: string }[] = [];
  private scene: PlayableScene | null = null;
  private since = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private drawn = 0;
  private missed = 0;
  private tooSlow = false;

  constructor(
    private readonly server: string,
    private readonly page: string,
    /** Whether something else on the page comes first; a scene goes on from there. */
    private readonly waits: () => boolean
  ) {}

  /** Resolves once the stage has its place. */
  async open(): Promise<void> {
    const get = (r: Response) =>
      r.ok ? r.text() : Promise.reject(new Error(String(r.status)));
    const css = await fetch(`${this.server}/static/c38/stage/stickman.css`, {
      cache: 'no-cache',
    })
      .then(get)
      .catch(() => bundledStageCss().then(get))
      .catch(() => '');
    this.style.textContent = forElements(css);
    document.head.append(this.style);
  }

  show(scene: PlayableScene | null): void {
    clearTimeout(this.timer);
    this.clear();
    this.scene = scene;
    if (!scene || this.tooSlow) return;
    const wrapper = document.querySelector(
      `[data-page="sign-in"][data-name="${this.page}"] [data-ui="brand-logo"]`
    )?.parentElement;
    if (!wrapper) return;
    const names = scene.hasDigits ? ['stage', 'stage-digits'] : ['stage'];
    for (const name of names) {
      const box = document.createElement('div');
      box.dataset.c38 = name;
      box.setAttribute('aria-hidden', 'true');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', scene.viewBox);
      box.append(svg);
      wrapper.append(box);
      this.boxes.push({ box, svg, last: '' });
    }
    this.since = performance.now();
    this.drawn = -1;
    this.missed = 0;
    this.draw();
  }

  close(): void {
    clearTimeout(this.timer);
    this.clear();
    this.scene = null;
    this.style.remove();
  }

  private clear(): void {
    for (const { box } of this.boxes) box.remove();
    this.boxes = [];
  }

  private readonly draw = () => {
    if (!this.scene) return;
    if (this.waits() || document.hidden) {
      this.since = performance.now() - (this.drawn + 1) * PICTURE_MS;
      this.timer = setTimeout(this.draw, 100);
      return;
    }
    const passed = performance.now() - this.since;
    const at = Math.floor(passed / PICTURE_MS);
    // Not by requestAnimationFrame, which the renderer calls back at once while nothing on the page has changed.
    this.timer = setTimeout(this.draw, (at + 1) * PICTURE_MS - passed + 1);
    if (at === this.drawn) return;
    // A scene without its movement is worse than none.
    this.missed = Math.max(0, this.missed + at - this.drawn - 1 - 0.3);
    this.drawn = at;
    if (this.missed > MOST_MISSED) {
      this.tooSlow = true;
      this.show(null);
      return;
    }
    // In the middle of a picture's time, as two show at once on its edges.
    const time = ((at + 0.5) * PICTURE_MS) / 1000;
    for (const [i, stage] of this.boxes.entries()) {
      const next = this.scene.at(time, i > 0);
      if (next !== stage.last) stage.svg.innerHTML = next;
      stage.last = next;
    }
  };
}

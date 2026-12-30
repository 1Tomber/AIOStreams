import React from 'react';

/** Outlasts index.html's exit animations. */
const EXIT_MS = 750;
/** c38: the fall onto the sign-in's logo, faster towards its end. */
const MOVE_MS = 350;
const MOVE_EASE = 'cubic-bezier(0.5, 0, 0.9, 0.6)';

/** c38: set by index.html; resolves once its wordmark has locked. */
declare global {
  interface Window {
    c38Reveal?: () => Promise<void>;
  }
}

/** c38: the root says so too, as the app's own renderer takes no notice that `:has(#splash)` has ended until something else changes. */
function remove(splash: HTMLElement): void {
  splash.remove();
  document.documentElement.dataset.c38Open = '';
}

export function endSplash(): void {
  const splash = document.getElementById('splash');
  if (!splash || splash.dataset.ending !== undefined) return;
  splash.dataset.ending = '';
  const root = document.getElementById('root');
  if (root) root.dataset.arriving = '';
  setTimeout(() => {
    remove(splash);
    if (root) delete root.dataset.arriving;
  }, EXIT_MS);
}

const FILL_LIMIT_MS = 4000;
const CHECK_MS = 100;

function onScreen(element: Element): boolean {
  const r = element.getBoundingClientRect();
  return (
    r.width > 0 &&
    r.bottom > 0 &&
    r.top < innerHeight &&
    r.right > 0 &&
    r.left < innerWidth
  );
}

function loadingOnScreen(): boolean {
  for (const skeleton of document.querySelectorAll('.UI-Skeleton__root'))
    if (onScreen(skeleton)) return true;
  for (const image of document.querySelectorAll('img'))
    if (!image.complete && onScreen(image)) return true;
  return false;
}

/** Ends the splash once `rendered` passes and nothing on screen is still loading. */
function endWhenFilled(rendered: () => boolean): void {
  const limit = performance.now() + FILL_LIMIT_MS;
  setTimeout(endSplash, FILL_LIMIT_MS);
  const check = () => {
    if (performance.now() >= limit) return;
    if (!rendered() || loadingOnScreen())
      return void setTimeout(check, CHECK_MS);
    // Loaded pictures can still be decoding.
    const shown = [...document.querySelectorAll('img')].filter(onScreen);
    void Promise.all(
      shown.map((image) => image.decode().catch(() => undefined))
    ).then(endSplash);
  };
  check();
}

/** The sign-in or profile screen's logo, which the start screen's wordmark falls onto. */
const logoOf = () =>
  document.querySelector<HTMLElement>(
    '[data-page="sign-in"] [data-ui="brand-logo"]'
  );

/**
 * Where the logo's frame is: the CSS that sets the logo names how far in from its
 * box, top and bottom then left and right. Null where it doesn't.
 */
function frameOf(logo: HTMLElement): DOMRect | null {
  const [v, h = v] = getComputedStyle(logo)
    .getPropertyValue('--c38-logo-inset')
    .trim()
    .split(/\s+/)
    .map((part) => parseFloat(part) / 100);
  if (!(v >= 0 && v < 0.5 && h >= 0 && h < 0.5)) return null;
  const box = logo.getBoundingClientRect();
  return new DOMRect(
    box.x + box.width * h,
    box.y + box.height * v,
    box.width * (1 - 2 * h),
    box.height * (1 - 2 * v)
  );
}

/* How the server's wordmark differs from the start screen's, in letter sizes: its frame's width, and where its letters
 * stand, across and down. */
const FRAME_EM = 122 / 56;
const ACROSS_EM = [-0.046, -0.019, 0.03];
const DOWN_EM = 0.0135;

async function fallOnto(
  splash: HTMLElement,
  logo: HTMLElement,
  to: DOMRect
): Promise<void> {
  const word = splash.querySelector<HTMLElement>('.wm')!;
  const frame = word.querySelector<HTMLElement>('.wm-frame')!;
  const from = frame.getBoundingClientRect();
  const em = parseFloat(getComputedStyle(word).fontSize);
  const scale = to.width / FRAME_EM / em;
  const timing: KeyframeAnimationOptions = {
    duration: MOVE_MS,
    easing: MOVE_EASE,
    fill: 'forwards',
  };
  // c38: both ends are written out, as the app's own renderer jumps to a lone end keyframe.
  const shift = (x: number, y: number, scale = 1) => [
    { transform: 'translate(0px, 0px) scale(1)' },
    { transform: `translate(${x}px, ${y}px) scale(${scale})` },
  ];
  splash.style.pointerEvents = 'none';
  logo.style.opacity = '0';
  const glow = splash.querySelector('.wm-glow');
  glow?.animate([{ opacity: getComputedStyle(glow).opacity }, { opacity: 0 }], {
    duration: MOVE_MS,
    fill: 'forwards',
  });
  const moves = [
    word.animate(
      shift(
        to.x + to.width / 2 - (from.x + from.width / 2),
        to.y + to.height / 2 - (from.y + from.height / 2),
        scale
      ),
      timing
    ),
    frame.animate(
      [
        { transform: 'scale(1, 1)' },
        {
          transform: `scale(${to.width / scale / from.width}, ${to.height / scale / from.height})`,
        },
      ],
      timing
    ),
    ...[...word.querySelectorAll('.wm-ch')].map((letter, i) =>
      letter.animate(shift(ACROSS_EM[i] * em, DOWN_EM * em), timing)
    ),
    splash.animate(
      [
        { backgroundColor: getComputedStyle(splash).backgroundColor },
        { backgroundColor: 'transparent' },
      ],
      { duration: MOVE_MS, fill: 'forwards' }
    ),
  ];
  await Promise.allSettled(moves.map((move) => move.finished));
  logo.style.opacity = '';
  remove(splash);
}

/** c38: what the sign-in's CSS sets its text in. One it doesn't name is ready at once. */
// eslint-disable-next-line lingui/no-unlocalized-strings -- CSS fonts
const FONTS = ['600 1em "IBM Plex Mono"', '1em "Atkinson Hyperlegible Next"'];
/** A font that doesn't come must not hold up the start. */
const FONTS_MS = 1500;

const fontsReady = () =>
  Promise.race([
    // A page without document.fonts (the app's own renderer may lack it) just waits.
    Promise.allSettled(FONTS.map(async (font) => document.fonts.load(font))),
    new Promise((done) => setTimeout(done, FONTS_MS)),
  ]);

const frame = () => new Promise((done) => setTimeout(done, 50));

const entering = (logo: HTMLElement) =>
  !!logo.parentElement &&
  getComputedStyle(logo.parentElement).transform !== 'none';

/** c38: shuffles on until the page shows something, then reveals c38 and hands over. */
async function reveal(rendered?: () => boolean): Promise<void> {
  // The sign-in page may still be loading what it needs; not forever.
  for (let i = 0; i < 80 && !document.querySelector('[data-page]'); i++)
    await frame();
  await fontsReady();
  document.documentElement.dataset.c38Arrived = '';
  await window.c38Reveal?.();
  const splash = document.getElementById('splash');
  if (!splash || splash.dataset.ending !== undefined) return;
  const logo = logoOf();
  // The page's own entrance scales the logo at first, which would put its frame elsewhere.
  for (let i = 0; logo && i < 20 && entering(logo); i++) await frame();
  const to = logo && frameOf(logo);
  if (logo && to) await fallOnto(splash, logo, to);
  else if (rendered) endWhenFilled(rendered);
  else endSplash();
}

let revealing = false;
/** `rendered` holds the splash until it passes and nothing on screen is still loading. */
export function SplashEnd({ rendered }: { rendered?: () => boolean }): null {
  React.useEffect(() => {
    if (revealing) return;
    revealing = true;
    // Whatever goes wrong, the start screen must not stay.
    reveal(rendered).catch(endSplash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

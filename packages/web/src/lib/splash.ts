import React from 'react';

/** Outlasts index.html's exit animations. */
const EXIT_MS = 750;
/** c38: the move to the sign-in's logo. */
const MOVE_MS = 550;

/** c38: set by index.html; resolves once its wordmark has locked. */
declare global {
  interface Window {
    c38Reveal?: () => Promise<void>;
  }
}

export function endSplash(): void {
  const splash = document.getElementById('splash');
  if (!splash || splash.dataset.ending !== undefined) return;
  splash.dataset.ending = '';
  const root = document.getElementById('root');
  if (root) root.dataset.arriving = '';
  setTimeout(() => {
    splash.remove();
    if (root) delete root.dataset.arriving;
  }, EXIT_MS);
}

/** The sign-in or profile screen's logo, which the start screen's wordmark moves to. */
const logoOf = () =>
  document.querySelector<HTMLElement>(
    '[data-page="sign-in"] [data-ui="brand-logo"]'
  );

function moveToLogo(splash: HTMLElement, logo: HTMLElement): void {
  const word = splash.querySelector<HTMLElement>('.wm')!;
  const glow = splash.querySelector<HTMLElement>('.wm-glow');
  const from = word.getBoundingClientRect();
  const to = logo.getBoundingClientRect();
  // arrived.svg: 216 x 160, its frame 100 wide, fitted into the logo's box.
  const scale = (100 * Math.min(to.width / 216, to.height / 160)) / from.width;
  const x = to.x + to.width / 2 - (from.x + from.width / 2);
  const y = to.y + to.height / 2 - (from.y + from.height / 2);
  splash.style.pointerEvents = 'none';
  splash.style.transition = `background-color ${MOVE_MS}ms ease-out`;
  logo.style.opacity = '0';
  word.style.transition = `transform ${MOVE_MS}ms cubic-bezier(0.3, 0.1, 0.2, 1)`;
  requestAnimationFrame(() => {
    if (glow) glow.style.opacity = '0';
    splash.style.backgroundColor = 'transparent';
    word.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  });
  setTimeout(() => {
    logo.style.opacity = '';
    splash.remove();
  }, MOVE_MS + 50);
}

/** c38: what the sign-in's CSS sets its text in. One it doesn't name is ready at once. */
const FONTS = ['600 1em "IBM Plex Mono"', '1em "Atkinson Hyperlegible Next"'];
/** A font that doesn't come must not hold up the start. */
const FONTS_MS = 1500;

const fontsReady = () =>
  Promise.race([
    Promise.allSettled(FONTS.map((font) => document.fonts.load(font))),
    new Promise((done) => setTimeout(done, FONTS_MS)),
  ]);

const frame = () => new Promise((done) => setTimeout(done, 50));

/** c38: shuffles on until the page shows something, then reveals c38 and hands over. */
async function reveal(): Promise<void> {
  // The sign-in page may still be loading what it needs; not forever.
  for (let i = 0; i < 80 && !document.querySelector('[data-page]'); i++)
    await frame();
  await fontsReady();
  document.documentElement.dataset.c38Arrived = '';
  await window.c38Reveal?.();
  const splash = document.getElementById('splash');
  if (!splash || splash.dataset.ending !== undefined) return;
  const logo = logoOf();
  if (logo) moveToLogo(splash, logo);
  else endSplash();
}

let revealing = false;
export function SplashEnd(): null {
  React.useEffect(() => {
    if (revealing) return;
    revealing = true;
    void reveal();
  }, []);
  return null;
}

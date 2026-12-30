/* eslint-disable lingui/no-unlocalized-strings -- c38: cipher signs and SVG path data */
import React from 'react';
import { createLive } from '@/lib/live-value';

/**
 * c38: how a Quick Connect code comes in, for the app's own renderer: there the server's CSS can't, as each of its
 * two reveals is a cover that an animation takes away, and the cover stays (c38/before.css turns both off). The same
 * pictures at the same times, but by the clock and without a cover on the digits: a late timer only shortens it.
 */

/** The grey signs, one row of six after the other, as the server's `c38-qc-cipher` has them. */
const SIGNS = [
  'zdd*&3',
  '2b&eb1',
  'z%5xcb',
  '8&bz*9',
  'h+xc7z',
  '2hf4eh',
  '80cc*r',
  '%>zk04',
];
const SIGN_MS = 60;
/** The squares lock from the left, the first one now and each one this much later. */
const LOCK_FROM_MS = 1050;
const LOCK_MS = 150;
const DIGITS = 6;
const LOCKED_MS = LOCK_FROM_MS + (DIGITS - 1) * LOCK_MS;

/** The QR code's scramble: black, its corners, noise, a heart, and then the code. */
const QR_FROM_MS = 2200;
const QR_FRAME_MS = 100;
const QR_FRAMES = 27;
const QR_MS = QR_FROM_MS + (QR_FRAMES - 1) * QR_FRAME_MS;

/** The start screen is long gone by then. */
const WAIT_LIMIT_MS = 8000;

/** Whether the code and its QR code are there to be read, for what should not get in their way. */
export const codeShown = createLive(false);

/** How long the reveal has run, in steps, from when the start screen has gone; `Infinity` once it is over. */
function useReveal(step: number, ends: number): number {
  const [passed, setPassed] = React.useState(0);
  React.useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPassed(Infinity);
      return;
    }
    const mounted = performance.now();
    let from: number | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const now = performance.now();
      if (
        from === undefined &&
        (!document.getElementById('splash') || now - mounted > WAIT_LIMIT_MS)
      )
        from = now;
      const at = from === undefined ? 0 : now - from;
      if (at >= ends) return setPassed(Infinity);
      setPassed(Math.floor(at / step) * step);
      timer = setTimeout(next, step - (at % step) + 1);
    };
    next();
    return () => clearTimeout(timer);
  }, [step, ends]);
  return passed;
}

/** The code's digits, for the text of the code; a new one takes a new `key`. */
export function RevealedDigits({ code }: { code: string }) {
  const passed = useReveal(SIGN_MS / 2, LOCKED_MS);
  if (passed === Infinity) return code;
  const locked =
    passed < LOCK_FROM_MS
      ? 0
      : 1 + Math.floor((passed - LOCK_FROM_MS) / LOCK_MS);
  const signs = SIGNS[Math.floor(passed / SIGN_MS) % SIGNS.length];
  return (
    <>
      {code.slice(0, locked)}
      <span aria-hidden style={{ color: 'rgb(var(--color-gray-500))' }}>
        {signs.slice(locked, code.length)}
      </span>
    </>
  );
}

interface Frame {
  black: string;
  white: string;
}

const RUN = /M(\d+) (\d+)h(\d+)v1h-\d+z/g;

/** The scramble's file has its frames side by side, each path in runs of modules that may go on into the next. */
function readFrames(svg: string): { side: number; frames: Frame[] } | null {
  const [, width, side] = (/viewBox="0 0 (\d+) (\d+)"/.exec(svg) ?? []).map(
    Number
  );
  if (!side || width !== side * QR_FRAMES) return null;
  const frames = Array.from({ length: QR_FRAMES }, () => ({
    black: '',
    white: '',
  }));
  for (const [, fill, d] of svg.matchAll(/<path fill="([^"]*)" d="([^"]*)"/g)) {
    const color = fill === '#000' ? 'black' : 'white';
    for (const run of d.matchAll(RUN)) {
      const y = run[2];
      let x = Number(run[1]);
      const end = x + Number(run[3]);
      while (x < end) {
        const frame = Math.floor(x / side);
        const to = Math.min(end, (frame + 1) * side);
        frames[frame][color] +=
          `M${x - frame * side} ${y}h${to - x}v1h${x - to}z`;
        x = to;
      }
    }
  }
  return { side, frames };
}

let scramble: ReturnType<typeof load> | undefined;
const load = () =>
  fetch('/static/c38/c38-code-qr-scramble-app.svg')
    .then((r) => (r.ok ? r.text() : ''))
    .then(readFrames)
    .catch(() => null);

/** What lies over the QR code until it is its turn; nothing once it is. A new code's takes a new `key`. */
export function QrScramble() {
  const passed = useReveal(QR_FRAME_MS, QR_MS);
  const [read, setRead] = React.useState<Awaited<typeof scramble>>(null);
  React.useEffect(() => {
    let gone = false;
    void (scramble ??= load()).then((it) => {
      if (!gone) setRead(it);
    });
    return () => {
      gone = true;
    };
  }, []);
  const over = passed === Infinity;
  React.useEffect(() => {
    codeShown.set(over);
    return () => codeShown.set(false);
  }, [over]);
  if (over) return null;
  const at = Math.max(0, Math.floor((passed - QR_FROM_MS) / QR_FRAME_MS));
  const { side, frames } = read ?? { side: 33, frames: null };
  // Without its pictures, black until the noise would begin.
  const frame =
    frames?.[at] ??
    (at < 4 ? { black: `M0 0h${side}v${side}h-${side}z`, white: '' } : null);
  if (!frame) return null;
  return (
    <svg
      data-c38="qr-scramble"
      aria-hidden
      viewBox={`0 0 ${side} ${side}`}
      shapeRendering="crispEdges"
    >
      {frame.black && <path d={frame.black} style={{ fill: '#000' }} />}
      {frame.white && <path d={frame.white} style={{ fill: '#f0e8d6' }} />}
    </svg>
  );
}

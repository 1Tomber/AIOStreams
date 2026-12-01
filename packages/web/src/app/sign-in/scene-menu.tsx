/* eslint-disable lingui/no-unlocalized-strings -- c38: for reviewing the scenes, not for everyone */
import React from 'react';
import { createPortal } from 'react-dom';
import { currentHost } from '@/lib/hosts';
import { focusOn, isRepeat, isTextField } from '@/lib/input';
import { dialogOpen, startOf } from '@/lib/input/focus';
import { keyInput } from '@/lib/input/keys';
import { useServerInfo } from '@/lib/jellyfin/server-info';
import { useLive } from '@/lib/live-value';
import { Stage } from './stage';

/** What opens the menu. */
const SEQUENCE = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
].join();
const STEPS = SEQUENCE.split(',').length;
/** A longer pause between two presses starts over. */
const PAUSE_MS = 4000;

/** Only watches the arrows, which move focus as ever. */
function useSequence(on: boolean, run: () => void): void {
  const latest = React.useRef(run);
  React.useEffect(() => {
    latest.current = run;
  });
  React.useEffect(() => {
    if (!on) return;
    let seen: string[] = [];
    let at = 0;
    const pressed = (e: KeyboardEvent) => {
      const input = keyInput(e);
      if (!input || isRepeat(e)) return;
      if (e.timeStamp - at >= PAUSE_MS) seen = [];
      at = e.timeStamp;
      const elsewhere =
        dialogOpen() || (e.target instanceof Element && isTextField(e.target));
      seen =
        input.startsWith('Arrow') && !elsewhere
          ? [...seen, input].slice(-STEPS)
          : [];
      if (seen.join() !== SEQUENCE) return;
      seen = [];
      latest.current();
    };
    window.addEventListener('keydown', pressed, true);
    return () => window.removeEventListener('keydown', pressed, true);
  }, [on]);
}

function Menu({ stage, onClose }: { stage: Stage; onClose: () => void }) {
  const box = React.useRef<HTMLDivElement>(null);
  const { scenes, state } = useLive(stage.list);
  const playing = useLive(stage.playing);
  const continuous = useLive(stage.continuous);

  // Asked afresh each time, as scenes come and go while they are reviewed.
  React.useEffect(() => void stage.reload(), [stage]);

  // Focus comes in, and goes back to where it was or to the page's start.
  React.useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const start = box.current && startOf(box.current);
    if (start) focusOn(start);
    return () => {
      const to = from?.isConnected && from !== document.body ? from : startOf();
      if (to) focusOn(to);
    };
  }, []);

  const latest = React.useRef(onClose);
  React.useEffect(() => {
    latest.current = onClose;
  });
  // Back is an Escape here (lib/input), wherever focus is.
  React.useEffect(() => {
    const pressed = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      latest.current();
    };
    window.addEventListener('keydown', pressed, true);
    return () => window.removeEventListener('keydown', pressed, true);
  }, []);

  const entry = (
    key: string,
    title: string,
    run: () => void,
    { more = '', pressed, start = false }: EntryOptions = {}
  ) => (
    <button
      key={key}
      type="button"
      data-ui="scene-menu-item"
      data-nav-start={start ? '' : undefined}
      aria-pressed={pressed}
      className="block w-full flex-none px-3 py-1.5 text-start"
      onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
      onClick={run}
    >
      <span className="block">{title}</span>
      {more && <span className="block text-sm text-[--muted]">{more}</span>}
    </button>
  );

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label="Scenes"
      data-state="open"
      data-ui="scene-menu"
      data-c38="scene-menu"
      tabIndex={-1}
      // As tall as its entries, and clear of the logo, which shows what is picked.
      className="fixed bottom-6 end-6 z-50 flex max-h-[50vh] w-72 scroll-py-2 flex-col overflow-y-auto border border-white/10 bg-black p-2 outline-none"
    >
      {entry(
        ':mode',
        continuous ? 'Continuous play' : 'Repeat one',
        () => stage.toggle(),
        { start: true, pressed: continuous }
      )}
      {entry(
        ':reload',
        state === 'loading'
          ? 'Loading…'
          : state === 'failed'
            ? 'No list, try again'
            : 'Reload list',
        () => void stage.reload()
      )}
      {scenes.map((scene) =>
        entry(
          scene.slug,
          `${playing === scene.slug ? '▸ ' : ''}${scene.title || scene.slug}`,
          () => stage.pick(scene),
          {
            pressed: playing === scene.slug,
            more: [
              scene.fsk != null && `FSK ${scene.fsk}`,
              scene.wave != null && `Wave ${scene.wave}`,
            ]
              .filter(Boolean)
              .join(' · '),
          }
        )
      )}
    </div>,
    document.body
  );
}

interface EntryOptions {
  more?: string;
  pressed?: boolean;
  start?: boolean;
}

/** c38: the scenes the stickmen play on the logo, and on TVs a hidden menu of them, for review. */
export function Scenes() {
  const { logo } = useServerInfo();
  const server = React.useMemo(() => {
    try {
      const { origin, hostname } = new URL(logo ?? '');
      return /(^|\.)c38\.net$/.test(hostname) ? origin : null;
    } catch {
      return null;
    }
  }, [logo]);

  // Anew with every page, so each starts with a shuffle of its own.
  const [stage, setStage] = React.useState<Stage | null>(null);
  React.useEffect(() => {
    if (!server || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return;
    const next = new Stage(server);
    setStage(next);
    void next.start();
    return () => {
      next.stop();
      setStage(null);
    };
  }, [server]);

  const [open, setOpen] = React.useState(false);
  useSequence(!!stage && !!currentHost().tv && !open, () => setOpen(true));
  return open && stage ? (
    <Menu stage={stage} onClose={() => setOpen(false)} />
  ) : null;
}

/* eslint-disable lingui/no-unlocalized-strings -- c38: for reviewing the scenes, not for everyone */
import React from 'react';
import { createPortal } from 'react-dom';
import { currentHost } from '@/lib/hosts';
import { focusOn, isRepeat, isTextField } from '@/lib/input';
import { dialogOpen, startOf } from '@/lib/input/focus';
import { keyInput } from '@/lib/input/keys';
import { useServerInfo } from '@/lib/jellyfin/server-info';

/** What opens the menu, followed by OK. */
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

interface Scene {
  slug: string;
  title?: string;
  fsk?: number;
  wave?: number | string | null;
}

/** Only watches the arrows, which move focus as ever; the OK that ends the sequence does nothing else. */
function useSequence(on: boolean, run: () => void): void {
  const latest = React.useRef(run);
  React.useEffect(() => {
    latest.current = run;
  });
  React.useEffect(() => {
    if (!on) return;
    let seen: string[] = [];
    let at = 0;
    // Opens once OK is let go, or the same press would pick what the menu focuses.
    let opening = false;
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const typed = (e: KeyboardEvent) => {
      if (opening) swallow(e);
    };
    const released = (e: KeyboardEvent) => {
      if (!opening || keyInput(e) !== 'Enter') return;
      opening = false;
      swallow(e);
      latest.current();
    };
    const pressed = (e: KeyboardEvent) => {
      const input = keyInput(e);
      if (!input) return;
      // Its repeats, and what a press that could be held does when let go (lib/input's `replay`).
      if (opening && input === 'Enter') return swallow(e);
      if (isRepeat(e)) return;
      const complete = seen.join() === SEQUENCE && e.timeStamp - at < PAUSE_MS;
      if (e.timeStamp - at >= PAUSE_MS) seen = [];
      at = e.timeStamp;
      if (
        dialogOpen() ||
        (e.target instanceof Element && isTextField(e.target))
      ) {
        seen = [];
        return;
      }
      if (input === 'Enter' && complete) {
        swallow(e);
        seen = [];
        opening = true;
        return;
      }
      opening = false;
      seen = input.startsWith('Arrow') ? [...seen, input].slice(-STEPS) : [];
    };
    window.addEventListener('keydown', pressed, true);
    window.addEventListener('keypress', typed, true);
    window.addEventListener('keyup', released, true);
    return () => {
      window.removeEventListener('keydown', pressed, true);
      window.removeEventListener('keypress', typed, true);
      window.removeEventListener('keyup', released, true);
    };
  }, [on]);
}

const playing = () => document.documentElement.dataset.c38Scene ?? null;

/** The server's CSS plays the scene on the logo; none is its default. */
function play(slug: string | null): void {
  if (slug) document.documentElement.dataset.c38Scene = slug;
  else delete document.documentElement.dataset.c38Scene;
}

function Menu({ server, onClose }: { server: string; onClose: () => void }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [scenes, setScenes] = React.useState<Scene[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [now, setNow] = React.useState(playing);

  React.useEffect(() => {
    let live = true;
    fetch(`${server}/static/c38/stage/scenes.json`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((list: { scenes?: Scene[] }) => {
        if (!live) return;
        setScenes(
          (list.scenes ?? []).filter((s) => /^[\w-]+$/.test(s?.slug ?? ''))
        );
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [server]);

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

  const entry = (slug: string | null, title: string, more: string) => (
    <button
      key={slug ?? ''}
      type="button"
      data-ui="scene-menu-item"
      data-nav-start={slug === null ? '' : undefined}
      aria-pressed={now === slug}
      className="block w-full px-3 py-1.5 text-start"
      onClick={() => {
        play(slug);
        setNow(slug);
      }}
    >
      <span className="block">
        {now === slug ? '▸ ' : ''}
        {title}
      </span>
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
      tabIndex={-1}
      // Beside the logo, which shows what is picked.
      className="fixed inset-y-6 end-6 z-50 flex w-72 flex-col border border-white/10 bg-black p-3 outline-none"
    >
      <p className="px-3 pb-2 text-sm text-[--muted]">
        {failed
          ? 'No list of scenes on the server'
          : scenes
            ? `${scenes.length} scenes`
            : 'Loading…'}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {entry(null, 'Default', '')}
        {scenes?.map((s) =>
          entry(
            s.slug,
            s.title || s.slug,
            [
              s.fsk != null && `FSK ${s.fsk}`,
              s.wave != null && `Wave ${s.wave}`,
            ]
              .filter(Boolean)
              .join(' · ')
          )
        )}
      </div>
    </div>,
    document.body
  );
}

/** c38: on TVs, the scenes the stickmen play on the logo, for review. */
export function SceneMenu() {
  const { logo } = useServerInfo();
  const [open, setOpen] = React.useState(false);
  const server = React.useMemo(() => {
    try {
      const { origin, hostname } = new URL(logo ?? '');
      return /(^|\.)c38\.net$/.test(hostname) ? origin : null;
    } catch {
      return null;
    }
  }, [logo]);
  useSequence(!!server && !!currentHost().tv && !open, () => setOpen(true));
  return open && server ? (
    <Menu server={server} onClose={() => setOpen(false)} />
  ) : null;
}

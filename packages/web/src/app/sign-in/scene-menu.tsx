/* eslint-disable lingui/no-unlocalized-strings -- c38: for reviewing the scenes, not for everyone */
import React from 'react';
import { createPortal } from 'react-dom';
import { currentHost } from '@/lib/hosts';
import { focusOn, isRepeat, isTextField } from '@/lib/input';
import { dialogOpen, startOf } from '@/lib/input/focus';
import { keyInput } from '@/lib/input/keys';
import { useServerInfo } from '@/lib/jellyfin/server-info';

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

interface Scene {
  slug: string;
  title?: string;
  fsk?: number;
  wave?: number | string | null;
  file?: string;
  /** The same scene without the wait at its start. */
  now?: string;
}

/** What may go into the CSS below as it is. */
const FILE = /^[\w.-]+(\?[\w.=&-]*)?$/;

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

const playing = () => document.documentElement.dataset.c38Scene ?? null;

/** The server's CSS plays the scene, or the picture named beside it, on the logo; none is its default. */
function play(scene: Scene | null, server: string): void {
  const { dataset, style } = document.documentElement;
  const file = [scene?.now, scene?.file].find((name) => FILE.test(name ?? ''));
  if (file)
    style.setProperty(
      '--c38-scene-image',
      `url("${server}/static/c38/stage/${file}")`
    );
  else style.removeProperty('--c38-scene-image');
  if (scene) dataset.c38Scene = scene.slug;
  else delete dataset.c38Scene;
}

function Menu({ server, onClose }: { server: string; onClose: () => void }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [scenes, setScenes] = React.useState<Scene[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [now, setNow] = React.useState(playing);

  const [asked, setAsked] = React.useState(0);
  const [loading, setLoading] = React.useState(true);

  // The list there is stays until the next one has come.
  React.useEffect(() => {
    let live = true;
    setLoading(true);
    fetch(`${server}/static/c38/stage/scenes.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((list: { scenes?: Scene[] }) => {
        if (!live) return;
        setScenes(
          (list.scenes ?? []).filter((s) => /^[\w-]+$/.test(s?.slug ?? ''))
        );
        setFailed(false);
      })
      .catch(() => live && setFailed(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [server, asked]);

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

  const entry = (scene: Scene | null, title: string, more: string) => {
    const on = now === (scene?.slug ?? null);
    return (
      <button
        key={scene?.slug ?? ''}
        type="button"
        data-ui="scene-menu-item"
        data-nav-start={scene ? undefined : ''}
        aria-pressed={on}
        className="block w-full px-3 py-1.5 text-start"
        onClick={() => {
          play(scene, server);
          setNow(scene?.slug ?? null);
        }}
      >
        <span className="block">
          {on ? '▸ ' : ''}
          {title}
        </span>
        {more && <span className="block text-sm text-[--muted]">{more}</span>}
      </button>
    );
  };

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
        {loading
          ? 'Loading…'
          : failed
            ? 'No list of scenes on the server'
            : `${scenes?.length ?? 0} scenes`}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {entry(null, 'Default', '')}
        <button
          type="button"
          data-ui="scene-menu-item"
          className="block w-full px-3 py-1.5 text-start"
          onClick={() => setAsked((n) => n + 1)}
        >
          Reload list
        </button>
        {scenes?.map((s) =>
          entry(
            s,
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

/* eslint-disable lingui/no-unlocalized-strings -- c38: for reviewing the scenes, not for everyone */
import React from 'react';
import { createPortal } from 'react-dom';
import { BiPlay, BiRefresh } from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import { currentHost } from '@/lib/hosts';
import { focusOn, isRepeat, isTextField } from '@/lib/input';
import { dialogOpen, startOf } from '@/lib/input/focus';
import { keyInput } from '@/lib/input/keys';
import { useServerInfo } from '@/lib/jellyfin/server-info';
import { useLive } from '@/lib/live-value';
import { Stage, type StagePage } from './stage';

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
      className="fixed bottom-6 end-6 z-50 flex max-h-[50vh] w-72 flex-col border border-white/15 bg-[#070707] outline-none"
    >
      <div className="flex-none space-y-1 border-b border-white/15 p-1.5">
        <ModeSwitch on={continuous} onSwitch={() => stage.toggle()} />
        <Row
          mark={
            <BiRefresh className={cn(state === 'loading' && 'animate-spin')} />
          }
          title={
            state === 'loading'
              ? 'Loading…'
              : state === 'failed'
                ? 'No list, try again'
                : 'Reload list'
          }
          onPick={() => void stage.reload()}
        />
      </div>
      <ScrollList>
        {scenes.map((scene) => (
          <Row
            key={scene.slug}
            mark={playing === scene.slug && <BiPlay />}
            on={playing === scene.slug}
            title={scene.title || scene.slug}
            more={[
              scene.fsk != null && `FSK ${scene.fsk}`,
              scene.rev != null && `rev ${scene.rev}`,
            ]
              .filter(Boolean)
              .join(' · ')}
            onPick={() => stage.pick(scene)}
          />
        ))}
      </ScrollList>
    </div>,
    document.body
  );
}

/** Its own look when focused, as the frame for everything else would cut into the rows beside it. */
const FOCUS =
  'outline-none focus-visible:bg-[#ffa630]/15 focus-visible:shadow-[inset_0_0_0_2px_#ffa630]';

/** Left one scene over and over, right one after another. */
function ModeSwitch({ on, onSwitch }: { on: boolean; onSwitch: () => void }) {
  const side = (active: boolean) =>
    cn('text-sm', active ? 'text-[#f0e8d6]' : 'text-[--muted]');
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-ui="scene-menu-mode"
      data-nav-start=""
      data-focus="own"
      className={cn(
        'flex h-10 w-full items-center justify-between gap-2 px-3',
        FOCUS
      )}
      onClick={onSwitch}
    >
      <span className={side(!on)}>Repeat one</span>
      <span
        aria-hidden
        className={cn(
          'relative h-5 w-9 flex-none border-2 transition-colors',
          on ? 'border-[#ffa630] bg-[#ffa630]/25' : 'border-[#837c6e]'
        )}
      >
        <span
          className={cn(
            'absolute inset-y-0.5 start-0.5 w-3 transition-transform',
            on ? 'translate-x-4 bg-[#ffa630]' : 'bg-[#aba391]'
          )}
        />
      </span>
      <span className={side(on)}>Continuous play</span>
    </button>
  );
}

function Row({
  mark,
  title,
  more,
  on = false,
  onPick,
}: {
  mark?: React.ReactNode;
  title: string;
  more?: string;
  on?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      data-ui="scene-menu-item"
      data-focus="own"
      aria-pressed={on || undefined}
      className={cn(
        'flex min-h-10 w-full flex-none items-center gap-2 px-3 py-1.5 text-start',
        FOCUS
      )}
      onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
      onClick={onPick}
    >
      <span
        aria-hidden
        className={cn(
          'flex w-4 flex-none justify-center',
          on ? 'text-[#ffa630]' : 'text-[--muted]'
        )}
      >
        {mark}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className={cn('block truncate', on && 'text-[#ffa630]')}>
          {title}
        </span>
        {more && (
          <span className="block text-sm leading-snug text-[--muted]">
            {more}
          </span>
        )}
      </span>
    </button>
  );
}

/** Shows where there is more: a scrollbar of its own, which a TV's browser doesn't draw, and faded edges. */
function ScrollList({ children }: { children: React.ReactNode }) {
  const list = React.useRef<HTMLDivElement>(null);
  const [at, setAt] = React.useState({
    top: 0,
    height: 1,
    above: false,
    below: false,
  });
  const measure = React.useCallback(() => {
    const el = list.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    const next = {
      top: scrollTop / scrollHeight,
      height: clientHeight / scrollHeight,
      above: scrollTop > 1,
      below: scrollTop + clientHeight < scrollHeight - 1,
    };
    setAt((was) =>
      was.top === next.top &&
      was.height === next.height &&
      was.above === next.above &&
      was.below === next.below
        ? was
        : next
    );
  }, []);
  React.useLayoutEffect(measure);
  const edge = (shown: boolean) =>
    cn(
      'pointer-events-none absolute inset-x-0 h-8 from-[#070707] to-transparent transition-opacity',
      shown ? 'opacity-100' : 'opacity-0'
    );
  const scrolls = at.height < 0.999;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={list}
        data-ui="scene-menu-list"
        onScroll={measure}
        className={cn(
          'min-h-0 flex-1 scroll-py-8 overflow-y-auto p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          scrolls && 'pe-4'
        )}
      >
        {children}
      </div>
      <div
        aria-hidden
        className={cn(edge(at.above), 'top-0 bg-gradient-to-b')}
      />
      <div
        aria-hidden
        className={cn(edge(at.below), 'bottom-0 bg-gradient-to-t')}
      />
      {scrolls && (
        <div
          aria-hidden
          data-ui="scene-menu-scrollbar"
          className="absolute inset-y-1.5 end-1.5 w-1 bg-white/10"
        >
          <div
            className="absolute inset-x-0 bg-[#837c6e]"
            style={{ top: `${at.top * 100}%`, height: `${at.height * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}

/** c38: the scenes the stickmen play on the logo, and on TVs a hidden menu of them, for review. */
export function Scenes({ page }: { page: StagePage }) {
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
    const next = new Stage(server, page);
    setStage(next);
    void next.start();
    return () => {
      next.stop();
      setStage(null);
    };
  }, [server, page]);

  const [open, setOpen] = React.useState(false);
  useSequence(!!stage && !!currentHost().tv && !open, () => setOpen(true));
  return open && stage ? (
    <Menu stage={stage} onClose={() => setOpen(false)} />
  ) : null;
}

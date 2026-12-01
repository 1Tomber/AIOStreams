import React from 'react';
import { createLive, useLive } from '@/lib/live-value';

const players = createLive(0);

/** c38: counts a player as open while the component shows one, small or large. */
export function useOpenPlayer(open = true): void {
  React.useEffect(() => {
    if (!open) return;
    players.set(players.get() + 1);
    return () => players.set(players.get() - 1);
  }, [open]);
}

/** Whether any player is open, and for a moment after, as the next episode closes one and opens another. */
export function usePlayersOpen(forMs: number): boolean {
  const open = useLive(players) > 0;
  const [lingers, setLingers] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    return () => setLingers(true);
  }, [open]);
  React.useEffect(() => {
    if (open || !lingers) return;
    const timer = setTimeout(() => setLingers(false), forMs);
    return () => clearTimeout(timer);
  }, [open, lingers, forMs]);
  return open || lingers;
}

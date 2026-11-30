import { storage } from '@/lib/storage';

/**
 * c38: kids' profiles have no settings: the server's kids.css hides them. The
 * app remembers that per profile, as it can't load that CSS without a server.
 */
const kidKey = (base: string) => `c38-kids:${base}`;

export function isKid(base: string, userId: string | undefined): boolean {
  return !!userId && !!storage.get<string[]>(kidKey(base))?.includes(userId);
}

/** Looks at whether the settings are hidden, once the profile's CSS has loaded. */
export function noteKid(base: string, userId: string): () => void {
  const look = () => {
    const entry = document.querySelector('[data-name="settings"]');
    if (!entry) return;
    const kid = getComputedStyle(entry).display === 'none';
    const others = (storage.get<string[]>(kidKey(base)) ?? []).filter(
      (id) => id !== userId
    );
    storage.set(kidKey(base), kid ? [...others, userId] : others);
  };
  const timers = [2_000, 8_000, 30_000].map((ms) => setTimeout(look, ms));
  return () => timers.forEach(clearTimeout);
}

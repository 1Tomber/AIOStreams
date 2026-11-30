import { storage } from '@/lib/storage';

/** c38: half an hour after leaving the app it asks for the PIN again. */
export const IDLE_MS = 30 * 60_000;
/** The stamp is written at most this often. */
const NOTE_EVERY_MS = 10_000;

const activeKey = (base: string) => `c38-last-active:${base}`;

/** The app is open on the screen, or something plays. */
export function noteActive(base: string, now = Date.now()): void {
  const last = storage.get<number>(activeKey(base)) ?? 0;
  if (Math.abs(now - last) >= NOTE_EVERY_MS) storage.set(activeKey(base), now);
}

/** Not before the first stamp, so an update doesn't lock anyone out. */
export function isIdle(base: string, now = Date.now()): boolean {
  const last = storage.get<number>(activeKey(base));
  return !!last && now - last >= IDLE_MS;
}

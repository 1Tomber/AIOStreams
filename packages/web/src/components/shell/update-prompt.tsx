import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { toast } from '@/lib/toast';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { tvLayout } from '@/lib/device';
import type { AppUpdates } from '@/lib/hosts';
import { applyLabel, updateStatus } from '@/lib/hosts/shell/updates';
import { usePlayersOpen } from '@/lib/playback/open';
import { storage } from '@/lib/storage';

/** c38: a declined version isn't offered again for this long; Settings keeps offering it. */
const QUIET_MS = 24 * 60 * 60_000;
const DECLINED = 'c38-update-declined';
/** How long after a player has closed an offer waits. */
const SETTLE_MS = 1500;

interface Declined {
  version: string;
  at: number;
}

function quiet(version: string): boolean {
  const last = storage.get<Declined>(DECLINED);
  const ago = Date.now() - (last?.at ?? 0);
  // A clock that was set back must not keep it quiet for good.
  return last?.version === version && ago >= 0 && ago < QUIET_MS;
}

/** Whether the app is in front, rather than behind the launcher or another player. */
function useInFront(): boolean {
  return React.useSyncExternalStore(
    (changed) => {
      document.addEventListener('visibilitychange', changed);
      return () => document.removeEventListener('visibilitychange', changed);
    },
    () => !document.hidden
  );
}

export function UpdatePrompt({ updates }: { updates: AppUpdates }) {
  const update = updates.useStatus();
  const ready = update?.state === 'ready' ? update : null;
  // What is on offer, which stays while a newer look is under way.
  const [offer, setOffer] = React.useState<{
    version: string;
    text: string;
  } | null>(null);
  React.useEffect(() => {
    if (!ready) return;
    const version = ready.version ?? '';
    if (!quiet(version))
      setOffer({ version, text: updateStatus(ready, updates) });
  }, [ready, updates]);

  // Held while something plays, and shown once the player is left.
  const playing = usePlayersOpen(SETTLE_MS);
  const inFront = useInFront();
  const shown = offer && !playing && inFront ? offer : null;

  const decline = React.useCallback(() => {
    setOffer((was) => {
      if (was) storage.set(DECLINED, { version: was.version, at: Date.now() });
      return null;
    });
  }, []);
  // Android asks once more, and a no there is one here.
  const install = React.useCallback(() => {
    decline();
    updates.apply();
  }, [decline, updates]);

  // A remote can't reach a toast.
  const tv = tvLayout();
  const text = shown?.text;
  React.useEffect(() => {
    if (tv || !text) return;
    // Put away for a player, rather than by anyone.
    let away = false;
    const id = toast.custom(
      () => (
        <UpdateCard
          updates={updates}
          text={text}
          onLater={decline}
          onInstall={install}
        />
      ),
      { duration: Infinity, onDismiss: () => !away && decline() }
    );
    return () => {
      away = true;
      toast.dismiss(id);
    };
  }, [tv, text, updates, decline, install]);

  const asking = tv ? shown : null;
  return (
    <Modal
      data-ui="dialog"
      data-name="update"
      open={!!asking}
      onOpenChange={(open) => !open && decline()}
      title={t`Update ready`}
      description={offer?.text}
      contentClass="max-w-md"
    >
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          intent="gray-outline"
          className="rounded-full"
          onClick={decline}
        >
          <Trans>Later</Trans>
        </Button>
        <Button
          intent="white"
          className="rounded-full"
          autoFocus
          onClick={install}
        >
          {applyLabel(updates)}
        </Button>
      </div>
    </Modal>
  );
}

function UpdateCard({
  updates,
  text,
  onLater,
  onInstall,
}: {
  updates: AppUpdates;
  text: string;
  onLater(): void;
  onInstall(): void;
}) {
  return (
    <div data-ui="update-toast" className="w-full space-y-3">
      <div>
        <p className="font-semibold">
          <Trans>Update ready</Trans>
        </p>
        <p className="mt-1 text-xs font-normal text-[--muted] [overflow-wrap:anywhere]">
          {text}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          onClick={onLater}
        >
          <Trans>Later</Trans>
        </Button>
        <Button
          size="sm"
          intent="white"
          className="rounded-full"
          onClick={onInstall}
        >
          {applyLabel(updates)}
        </Button>
      </div>
    </div>
  );
}

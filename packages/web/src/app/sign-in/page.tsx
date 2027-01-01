import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion, useAnimate } from 'motion/react';
import { encode } from 'uqr';
import { BiLockAlt } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { TextInput } from '@aiostreams/ui/text-input';
import { PasswordInput } from '@aiostreams/ui/password-input';
import { cn } from '@aiostreams/ui/core/styling';
import { LoadingOverlay, LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { UserAvatar } from '@/components/user-avatar';
import { BrandLogo } from '@/components/brand-logo';
import {
  ConnectionError,
  JellyfinError,
  type JellyfinClient,
} from '@/lib/jellyfin/client';
import { currentHost } from '@/lib/hosts';
import { focusOn, useAction, useStart } from '@/lib/input';
import { dialogOpen } from '@/lib/input/focus';
import { configureUrl } from '@/lib/paths';
import { useServerInfo } from '@/lib/jellyfin/server-info';
import type { SavedServer } from '@/lib/jellyfin/servers';
import type {
  PickableUser,
  QuickConnectResult,
  UserDto,
} from '@/lib/jellyfin/types';

import { QrScramble, RevealedDigits } from './code-reveal';
import { Scenes } from './scene-menu';

/** Must match the server's `PIN_REQUIRED`. */
// eslint-disable-next-line lingui/no-unlocalized-strings -- the server's word
const PIN_REQUIRED = 'PIN required';

/** Why signing in failed: the app's words where the status says, else the server's. */
function signInError(err: unknown): string {
  if (err instanceof JellyfinError && err.status === 401)
    return t`That did not match. Try again.`;
  if (err instanceof JellyfinError && err.status === 429)
    return t`Too many tries. Wait a moment, then try again.`;
  if (err instanceof ConnectionError) return t`Can't reach the server`;
  return (err as Error | undefined)?.message || t`Sign in failed`;
}

export const SPRING = {
  type: 'spring',
  damping: 26,
  stiffness: 300,
  mass: 0.7,
} as const;
/* Each view fades both ways, so one brought back mid-exit returns to view. */
export const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.15 },
} as const;
export const RISE = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: SPRING,
} as const;

/** A short head shake, for a rejected password or PIN. */
export function useShake<T extends HTMLElement>() {
  const [scope, animate] = useAnimate<T>();
  const shake = React.useCallback(() => {
    if (scope.current)
      void animate(
        scope.current,
        { x: [0, -10, 10, -6, 6, -2, 0] },
        { duration: 0.42 }
      );
  }, [animate, scope]);
  return [scope, shake] as const;
}

export function ErrorLine({ error }: { error: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {error && (
        <motion.p
          key={error}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={SPRING}
          className="text-center text-sm text-red-300"
        >
          {error}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

export const AUTH_CARD =
  'mx-auto w-full max-w-sm space-y-4 rounded-2xl border border-white/10 bg-gray-950/80 p-6 shadow-xl';

export function Screen({
  name,
  className,
  children,
}: {
  name: string;
  className?: string;
  children: React.ReactNode;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  useStart(box, true);
  return (
    <div
      ref={box}
      data-page="sign-in"
      data-name={name}
      className="relative flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.18),transparent_60%)] px-4 pb-[max(3rem,env(safe-area-inset-bottom))] pt-[max(3rem,env(safe-area-inset-top))]"
    >
      <div className={cn('w-full max-w-3xl space-y-8', className)}>
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING}
        >
          <BrandLogo
            signIn
            className="mx-auto max-h-16 max-w-[16rem] object-contain"
          />
        </motion.div>
        {children}
      </div>
      {(name === 'quick-connect' || name === 'user-picker') && (
        <Scenes page={name} />
      )}
    </div>
  );
}

export type SignInLink = {
  label: string;
  onClick: () => void;
  /** c38: its `data-c38`, for the server's CSS. */
  c38?: string;
};

/** The ways off a sign-in screen. */
export function LinkRow({ links }: { links: (SignInLink | false | null)[] }) {
  const shown = links.filter((l): l is SignInLink => !!l);
  if (!shown.length) return null;
  return (
    <div
      data-ui="sign-in-links"
      className="flex flex-wrap justify-center gap-2"
    >
      {shown.map((link) => (
        <Button
          key={link.label}
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          data-c38={link.c38}
          data-keep={link.label}
          onClick={link.onClick}
        >
          {link.label}
        </Button>
      ))}
    </div>
  );
}

/** What a sign-in form asks for, by what the server takes. */
function signInCopy(
  configSignIn: boolean,
  pinSignIn: boolean,
  user: boolean,
  personal: boolean
) {
  if (personal)
    return pinSignIn
      ? { help: t`Use your PIN.`, username: t`User name`, password: t`PIN` }
      : {
          help: t`Use Quick Connect, or the configuration’s password.`,
          username: t`User name`,
          password: t`Password`,
        };
  if (!configSignIn)
    return {
      help: user
        ? t`Enter your password.`
        : t`Use your user name and password.`,
      username: t`User name`,
      password: t`Password`,
    };
  const help = user
    ? pinSignIn
      ? t`Use your PIN, or the configuration’s password.`
      : t`Use the configuration’s password.`
    : pinSignIn
      ? t`Use your user name and PIN, or the configuration’s UUID and its password.`
      : t`Use your configuration’s UUID or alias and its password.`;
  return {
    help,
    username: pinSignIn ? t`User or UUID` : t`UUID or alias`,
    password: pinSignIn ? t`PIN or password` : t`Password`,
  };
}

export function SignInPage({
  onSignIn,
  defaultUsername = '',
  user,
  avatar = null,
  links = [],
  onChangeServer,
}: {
  onSignIn: (username: string, password: string) => Promise<void>;
  defaultUsername?: string;
  /** Picked from the server's list, so only their secret is asked for. */
  user?: UserDto;
  avatar?: string | null;
  links?: SignInLink[];
  onChangeServer?: () => void;
}) {
  const info = useServerInfo();
  const configSignIn = !!info.features.configSignIn;
  const copy = signInCopy(configSignIn, info.pinSignIn, !!user, info.personal);
  const [username, setUsername] = React.useState(user?.Name ?? defaultUsername);
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // Set once the server has taken the password and wants a PIN as well.
  const [pin, setPin] = React.useState<string | null>(null);
  const [scope, shake] = useShake<HTMLFormElement>();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSignIn(
        username.trim(),
        pin === null ? password : `${password}/${pin}`
      );
    } catch (err) {
      if ((err as Error).message === PIN_REQUIRED) {
        setError(pin ? t`That did not match. Try again.` : null);
        setPin('');
      } else {
        setError(signInError(err));
      }
      shake();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen name="sign-in">
      <motion.div {...RISE}>
        <form
          ref={scope}
          onSubmit={submit}
          data-ui="auth-card"
          className={AUTH_CARD}
        >
          <div className="flex flex-col items-center gap-1 text-center">
            {user && (
              <UserAvatar
                name={user.Name}
                src={avatar}
                className="mb-2 size-16 text-2xl"
              />
            )}
            <h1 data-ui="page-title" className="text-xl font-semibold">
              {user ? user.Name : t`Sign in`}
            </h1>
            <p className="text-sm text-[--muted]">{copy.help}</p>
          </div>
          {!user && (
            <TextInput
              label={copy.username}
              value={username}
              onValueChange={setUsername}
              autoComplete="username"
              autoFocus={!defaultUsername}
              required
            />
          )}
          {/* A Jellyfin account can have no password; a configuration always has one. */}
          <PasswordInput
            label={copy.password}
            autoFocus={!!user || !!defaultUsername}
            value={password}
            onValueChange={(value) => {
              setPassword(value);
              setPin(null);
            }}
            required={configSignIn}
          />
          <AnimatePresence initial={false}>
            {pin !== null && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={SPRING}
                className="overflow-hidden"
              >
                <TextInput
                  label={t`PIN`}
                  help={t`This profile has a PIN.`}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  value={pin}
                  onValueChange={(v) =>
                    setPin(v.replace(/\D/g, '').slice(0, 12))
                  }
                />
              </motion.div>
            )}
          </AnimatePresence>
          <ErrorLine error={error} />
          <Button
            type="submit"
            intent="white"
            className="w-full rounded-full"
            loading={busy}
          >
            <Trans>Sign in</Trans>
          </Button>
          <LinkRow
            links={[
              ...links,
              !!onChangeServer && {
                label: t`Change server`,
                onClick: onChangeServer,
              },
            ]}
          />
        </form>
      </motion.div>
    </Screen>
  );
}

/** A server that did not answer; trying again keeps any sign-in. */
export function Unreachable({
  address,
  onRetry,
  onChangeServer,
}: {
  address: string;
  onRetry: () => void;
  onChangeServer?: () => void;
}) {
  return (
    <Screen name="unreachable">
      <motion.div
        {...RISE}
        data-ui="auth-card"
        data-nav-start
        className={cn(AUTH_CARD, 'text-center')}
      >
        <h1 data-ui="page-title" className="text-xl font-semibold">
          <Trans>Can’t reach the server</Trans>
        </h1>
        <p className="text-sm text-[--muted] [overflow-wrap:anywhere]">
          <Trans>
            {address} did not answer. Check that it is running, then try again.
          </Trans>
        </p>
        <Button
          intent="white"
          className="w-full rounded-full"
          onClick={onRetry}
        >
          <Trans>Try again</Trans>
        </Button>
        <LinkRow
          links={[
            !!onChangeServer && {
              label: t`Change server`,
              onClick: onChangeServer,
            },
          ]}
        />
      </motion.div>
    </Screen>
  );
}

/** A user's picture, as a server that lists its users gives it. */
export function publicAvatar(
  client: JellyfinClient,
  user: UserDto
): string | null {
  return user.PrimaryImageTag
    ? client.url(`/Users/${user.Id}/Images/Primary`, {
        tag: user.PrimaryImageTag,
        maxWidth: 256,
      })
    : null;
}

const QUICK_CONNECT_POLL_MS = 3000;

/** c38: the code as a QR code to c38.net/code, which fills it in there. */
const CodeQr = ({ code }: { code: string }) => {
  const { d, size } = React.useMemo(() => {
    const { data } = encode(`https://c38.net/code?c=${code}`, {
      ecc: 'M',
      border: 2,
    });
    let d = '';
    data.forEach((row, y) =>
      row.forEach((dark, x) => {
        // eslint-disable-next-line lingui/no-unlocalized-strings -- SVG path data
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      })
    );
    return { d, size: data.length };
  }, [code]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={code}
    >
      <rect width={size} height={size} fill="#f0e8d6" />
      <path d={d} fill="#12110f" />
    </svg>
  );
};

/** How long the server keeps a code. */
const CODE_LASTS_MS = 10 * 60_000;

/**
 * c38: when the next code comes, in place of the server CSS's countdown, which
 * the app's own renderer can't draw (c38/before.css turns that one off). By the
 * clock, so it is right again after the app was behind another.
 */
function CodeCountdown({ since }: { since: number }) {
  const [now, setNow] = React.useState(Date.now);
  const left = Math.min(
    CODE_LASTS_MS,
    Math.max(0, since + CODE_LASTS_MS - now)
  );
  React.useEffect(() => {
    const update = () => setNow(Date.now());
    // Just past the end of the second that shows.
    const timer = left > 0 && setTimeout(update, (left % 1000) + 10);
    document.addEventListener('visibilitychange', update);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [left]);
  const seconds = Math.ceil(left / 1000);
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <span data-c38="countdown" className="tabular-nums">
      {' · '}
      <Trans>new code in {time}</Trans>
    </span>
  );
}

/** c38: an expired code is replaced by itself this long after a key or tap, so a forgotten TV stops asking. */
const FETCH_CODES_MS = 60 * 60_000;
/** One gone sooner than this is the server's trouble, which asking again and again would only add to. */
const SHORTEST_CODE_MS = 60_000;
/** One older than this is replaced before c38.net is opened with it, which may take a while to sign up on. */
const LINK_CODE_MS = 90_000;

function quickConnectError(error: Error): string {
  const { message } = error;
  return t`Quick Connect is unavailable: ${message}`;
}

/**
 * c38: focus stays on the same part of a box, marked `data-keep`, when `key`
 * mounts the box afresh.
 */
function useKeptFocus(box: React.RefObject<HTMLElement | null>, key: string) {
  const last = React.useRef<{ part: string; shown: boolean } | null>(null);
  React.useEffect(() => {
    const focused = ({ target }: FocusEvent) => {
      const part =
        target instanceof HTMLElement && box.current?.contains(target)
          ? target.dataset.keep
          : undefined;
      last.current = part
        ? { part, shown: (target as Element).matches(':focus-visible') }
        : null;
    };
    const pressed = ({ target }: PointerEvent) => {
      if (!box.current?.contains(target as Node)) last.current = null;
    };
    document.addEventListener('focusin', focused);
    document.addEventListener('pointerdown', pressed, true);
    return () => {
      document.removeEventListener('focusin', focused);
      document.removeEventListener('pointerdown', pressed, true);
    };
  }, [box]);
  React.useLayoutEffect(() => {
    const at = document.activeElement;
    if (!last.current || (at && at !== document.body)) return;
    const { part, shown } = last.current;
    [...(box.current?.querySelectorAll<HTMLElement>('[data-keep]') ?? [])]
      .find((el) => el.dataset.keep === part)
      ?.focus({ preventScroll: true, focusVisible: shown } as FocusOptions);
  }, [box, key]);
}

/** Signing in with a code that an app already signed in to the server approves. */
function QuickConnectPage({
  client,
  onApproved,
  onBack,
  onChangeServer,
}: {
  client: JellyfinClient;
  onApproved: (secret: string) => Promise<void>;
  /** None where the code is the only way in. */
  onBack?: () => void;
  onChangeServer?: () => void;
}) {
  const info = useServerInfo();
  const queries = useQueryClient();
  const [attempt, setAttempt] = React.useState(0);
  const newRequest = () =>
    client.post<QuickConnectResult>('/QuickConnect/Initiate');
  const requestKey = ['jf-quick-connect', client.base, attempt];
  const request = useQuery({
    queryKey: requestKey,
    queryFn: newRequest,
    staleTime: Infinity,
    gcTime: 0,
  });
  const secret = request.data?.Secret ?? null;
  const status = useQuery({
    queryKey: ['jf-quick-connect-status', client.base, secret],
    queryFn: () =>
      client.get<QuickConnectResult>('/QuickConnect/Connect', { secret }),
    enabled: !!secret,
    refetchInterval: (query) =>
      query.state.data?.Authenticated ? false : QUICK_CONNECT_POLL_MS,
    gcTime: 0,
  });
  // c38: codes replaced while still good, as someone may be about to enter one
  // they copied. Each is asked about until the server forgets it.
  const [earlier, setEarlier] = React.useState<string[]>([]);
  const before = useQueries({
    queries: earlier.map((old) => ({
      queryKey: ['jf-quick-connect-status', client.base, old],
      queryFn: () =>
        client.get<QuickConnectResult>('/QuickConnect/Connect', {
          secret: old,
        }),
      refetchInterval: QUICK_CONNECT_POLL_MS,
      gcTime: 0,
    })),
  });
  const gone = earlier
    .filter((_, i) => {
      const why = before[i]?.error;
      return why instanceof JellyfinError && why.status === 404;
    })
    .join();
  React.useEffect(() => {
    if (gone)
      setEarlier((all) => all.filter((old) => !gone.split(',').includes(old)));
  }, [gone]);
  // Whichever is approved first signs in.
  const approvedSecret = status.data?.Authenticated
    ? secret
    : (earlier.find((_, i) => before[i]?.data?.Authenticated) ?? null);
  const approved = !!approvedSecret;
  // The server forgets a code after a while, so asking about it fails.
  const expired = status.isError;
  const [error, setError] = React.useState<string | null>(null);
  const signingIn = React.useRef(false);

  // c38: a new code by itself while the screen is open. Not when the server
  // can't be reached, which would be no reason to ask for another one.
  const used = React.useRef(Date.now());
  React.useEffect(() => {
    const note = () => void (used.current = Date.now());
    window.addEventListener('keydown', note, true);
    window.addEventListener('pointerdown', note, true);
    return () => {
      window.removeEventListener('keydown', note, true);
      window.removeEventListener('pointerdown', note, true);
    };
  }, []);
  const forgotten = expired && status.error instanceof JellyfinError;
  const codeSince = request.dataUpdatedAt;
  // Back from the browser, where signing up can outlast the code: coming back
  // counts as a key, and the code is checked at once.
  const [shown, setShown] = React.useState(!document.hidden);
  const { refetch } = status;
  React.useEffect(() => {
    const changed = () => {
      setShown(!document.hidden);
      if (document.hidden) return;
      used.current = Date.now();
      if (secret) void refetch();
      void queries.refetchQueries({
        queryKey: ['jf-quick-connect-status', client.base],
        predicate: (query) => query.queryKey[2] !== secret,
        type: 'active',
      });
    };
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  }, [secret, refetch, queries, client.base]);
  const renews =
    forgotten &&
    !approved &&
    !error &&
    shown &&
    Date.now() - codeSince >= SHORTEST_CODE_MS &&
    Date.now() - used.current < FETCH_CODES_MS;
  React.useEffect(() => {
    if (renews) setAttempt((n) => n + 1);
  }, [renews]);

  // c38: what the card shows. While the next code is fetched it all stays as
  // it was, and one that renews by itself doesn't say it has run out.
  const drawn = currentHost().renderer?.active;
  const live = {
    code: request.data,
    since: codeSince,
    expired: expired && !renews,
    forgotten: forgotten && !renews,
    offersNew: (expired && !renews) || request.isError || !!error,
  };
  const last = React.useRef(live);
  const view = request.isPending && last.current.code ? last.current : live;
  React.useEffect(() => {
    last.current = view;
  });
  // Mounted afresh for every code, so what the server's CSS plays on it plays again.
  const cardKey = view.code?.Secret ?? '';
  // c38 on a TV: the focus rests on the code, and on "New code" while there is one.
  const card = React.useRef<HTMLDivElement>(null);
  const startHere = React.useRef<HTMLDivElement>(null);
  const newCode = React.useRef<HTMLButtonElement>(null);
  const { offersNew } = view;
  const startsOnCode = isC38(client) && !!currentHost().tv;
  // Where this device has a browser to sign in or up in. The portal knows the app by a code it still has.
  const hasPortal =
    isC38(client) &&
    !currentHost().tv &&
    !!view.code?.Code &&
    !approved &&
    !view.forgotten;
  const opening = React.useRef(false);
  const openPortal = async () => {
    if (opening.current) return;
    opening.current = true;
    // One being fetched is waited for.
    const now =
      request.data ?? (await request.refetch({ cancelRefetch: false })).data;
    if (!now) {
      opening.current = false;
      return;
    }
    let code = now.Code;
    try {
      if (request.data && Date.now() - codeSince > LINK_CODE_MS) {
        const fresh = await newRequest();
        code = fresh.Code;
        // The new one too, should the code have run out by itself just now and another one show.
        setEarlier((all) => [
          ...new Set([
            ...all,
            ...[secret, fresh.Secret].filter((one) => one != null),
          ]),
        ]);
        queries.setQueryData(requestKey, fresh);
      }
    } catch {
      // The code there is has some life left, and c38.net follows the app from there.
    } finally {
      opening.current = false;
    }
    // What the portal calls this kind of device.
    // eslint-disable-next-line lingui/no-unlocalized-strings -- the portal's own words, in an address
    const kind = currentHost().window ? 'Computer' : 'Android';
    const url = `https://c38.net/code?c=${code}&kind=${kind}`;
    // A slow answer outlasts the tap, without which a window can't be opened; the app hands the address on either way.
    if (navigator.userActivation?.isActive ?? true)
      window.open(url, '_blank', 'noopener');
    else location.href = url;
  };
  React.useEffect(() => {
    if (!startsOnCode || dialogOpen()) return;
    // Not from another button, as a code that has run out is mostly replaced by itself.
    const at = document.activeElement;
    if (
      at &&
      at !== document.body &&
      at !== startHere.current &&
      card.current?.contains(at)
    )
      return;
    if (offersNew && newCode.current) focusOn(newCode.current);
    else startHere.current?.focus({ preventScroll: true });
  }, [startsOnCode, offersNew, cardKey]);

  const risen = React.useRef(false);
  React.useEffect(() => {
    risen.current = true;
  }, []);
  useKeptFocus(card, cardKey);

  React.useEffect(() => {
    if (!approvedSecret || signingIn.current) return;
    signingIn.current = true;
    onApproved(approvedSecret).catch((e: unknown) => {
      signingIn.current = false;
      setEarlier((all) => all.filter((old) => old !== approvedSecret));
      setError(signInError(e));
    });
  }, [approvedSecret, onApproved]);

  return (
    <Screen name="quick-connect">
      <motion.div
        key={cardKey}
        ref={card}
        {...RISE}
        initial={risen.current ? false : RISE.initial}
        data-ui="auth-card"
        // c38 on a TV starts on the code instead.
        data-nav-start={startsOnCode ? undefined : ''}
        className={cn(AUTH_CARD, 'text-center')}
      >
        <h1 data-ui="page-title" className="text-xl font-semibold">
          <Trans>Quick Connect</Trans>
        </h1>
        <p className="text-sm text-[--muted]">
          {configureUrl(client.base, info)
            ? t`Enter this code under Quick Connect in an app already signed in, or approve it on the configuration page.`
            : t`Enter this code under Quick Connect in an app already signed in to this server.`}
        </p>
        {isC38(client) && view.code?.Code && (
          <div data-c38="code-qr">
            <CodeQr code={view.code.Code} />
            {drawn && <QrScramble key={view.code.Code} />}
          </div>
        )}
        <div
          className="flex h-14 items-center justify-center outline-none"
          // Where a remote starts, so nothing is lit until a key asks for it.
          ref={startHere}
          tabIndex={startsOnCode ? 0 : undefined}
          data-nav-start={startsOnCode ? '' : undefined}
          data-focus={startsOnCode ? 'own' : undefined}
          data-keep="code"
        >
          {view.code ? (
            <span
              data-ui="quick-connect-code"
              className="select-all font-mono text-4xl font-semibold tracking-[0.3em]"
            >
              {drawn && isC38(client) && view.code.Code ? (
                <RevealedDigits key={view.code.Code} code={view.code.Code} />
              ) : (
                view.code.Code
              )}
            </span>
          ) : (
            !request.isError && <LoadingSpinner />
          )}
        </div>
        {view.code && !error && (
          <p className="text-sm text-[--muted]" data-c38="waiting">
            {approved
              ? t`Approved. Signing in…`
              : view.expired
                ? t`This code has expired.`
                : t`Waiting for approval…`}
            {isC38(client) && !offersNew && (
              <CodeCountdown since={view.since} />
            )}
          </p>
        )}
        <ErrorLine
          error={
            error ?? (request.isError ? quickConnectError(request.error) : null)
          }
        />
        {offersNew && (
          <Button
            ref={newCode}
            data-keep="new"
            intent="white"
            className="w-full rounded-full"
            onClick={() => {
              if (request.isPending) return;
              setError(null);
              setAttempt((n) => n + 1);
            }}
          >
            <Trans>New code</Trans>
          </Button>
        )}
        <LinkRow
          links={[
            hasPortal && {
              label: t`Sign in or register on c38.net`,
              onClick: () => void openPortal(),
              c38: 'portal-link',
            },
            !!onBack && { label: t`Back`, onClick: onBack },
            !!onChangeServer && {
              label: t`Change server`,
              onClick: onChangeServer,
            },
          ]}
        />
      </motion.div>
    </Screen>
  );
}

/** c38's own server, which Quick Connect alone signs in to. */
const isC38 = (client: JellyfinClient) =>
  /^https:\/\/([a-z0-9-]+\.)?c38\.net(\/|$)/.test(client.base);

/**
 * Signing in: the users a server lists, then a form for the one picked; typing
 * a name or Quick Connect stay a click away. A user's own address opens on them.
 */
export function SignInScreen({
  client,
  defaultUsername,
  onSignIn,
  onQuickConnect,
  onChangeServer,
}: {
  /** Signed out, on the server being signed in to. */
  client: JellyfinClient;
  defaultUsername: string;
  onSignIn: (username: string, password: string) => Promise<void>;
  onQuickConnect: (secret: string) => Promise<void>;
  onChangeServer?: () => void;
}) {
  const info = useServerInfo();
  const listed = useQuery({
    queryKey: ['jf-public-users', client.base],
    queryFn: () => client.get<UserDto[]>('/Users/Public').catch(() => []),
    staleTime: 5 * 60_000,
  });
  const quickConnectEnabled = useQuery({
    queryKey: ['jf-quick-connect-enabled', client.base],
    queryFn: () =>
      client.get<boolean>('/QuickConnect/Enabled').catch(() => false),
    staleTime: 5 * 60_000,
  });
  const [chosen, setChosen] = React.useState<UserDto | null>(null);
  const [typing, setTyping] = React.useState(false);
  // Null until Back or Quick Connect: c38 opens on the code, as its only way in.
  const [chosenQuickConnect, setQuickConnect] = React.useState<boolean | null>(
    null
  );
  if (listed.isLoading || (isC38(client) && quickConnectEnabled.isLoading))
    return <LoadingOverlay />;
  const quickConnect =
    chosenQuickConnect ?? (isC38(client) && !!quickConnectEnabled.data);
  if (quickConnect)
    return (
      <QuickConnectPage
        client={client}
        onApproved={onQuickConnect}
        onBack={isC38(client) ? undefined : () => setQuickConnect(false)}
        onChangeServer={isC38(client) ? onChangeServer : undefined}
      />
    );

  const users = listed.data ?? [];
  const personal = info.personal;
  const user = typing
    ? null
    : (chosen ?? (personal && users.length === 1 ? users[0] : null));
  const quickConnectLinks: SignInLink[] = quickConnectEnabled.data
    ? [{ label: t`Quick Connect`, onClick: () => setQuickConnect(true) }]
    : [];

  if (users.length && !user && !typing) {
    return (
      <UserPicker
        users={users.map((u) => ({
          user: u,
          avatar: publicAvatar(client, u),
          needs: null,
        }))}
        onPick={async ({ user: picked }) => {
          if (picked.HasPassword) setChosen(picked);
          else await onSignIn(picked.Name ?? '', '');
        }}
        links={[
          ...(personal
            ? []
            : [{ label: t`Other profile`, onClick: () => setTyping(true) }]),
          ...quickConnectLinks,
        ]}
        onChangeServer={onChangeServer}
      />
    );
  }
  const back: SignInLink[] =
    users.length && !personal
      ? [
          {
            label: t`Back`,
            onClick: () => {
              setChosen(null);
              setTyping(false);
            },
          },
        ]
      : [];
  return (
    <SignInPage
      key={user?.Id ?? 'typed'}
      onSignIn={onSignIn}
      defaultUsername={defaultUsername}
      user={user ?? undefined}
      avatar={user && publicAvatar(client, user)}
      links={[...back, ...quickConnectLinks]}
      onChangeServer={onChangeServer}
    />
  );
}

export const TILE = {
  hidden: { opacity: 0, y: 14, scale: 0.96 },
  shown: { opacity: 1, y: 0, scale: 1 },
};

export type PickerUser = PickableUser & { server?: SavedServer };

const pickerKey = (u: PickerUser) => `${u.server?.base ?? ''}|${u.user.Id}`;

/** Shared between the picker and the prompt, so one grows into the other. */
function SharedAvatar({
  user,
  className,
}: {
  user: PickerUser;
  className?: string;
}) {
  return (
    <motion.span
      layoutId={`avatar-${pickerKey(user)}`}
      transition={SPRING}
      className="block rounded-full"
    >
      <UserAvatar
        name={user.user.Name}
        src={user.avatar}
        className={className}
      />
    </motion.span>
  );
}

function SecretPrompt({
  user,
  busy,
  error,
  onSubmit,
  onBack,
}: {
  user: PickerUser;
  busy: boolean;
  error: string | null;
  onSubmit(secret: string): Promise<boolean>;
  onBack(): void;
}) {
  const askPassword = user.needs !== 'pin';
  const askPin = user.needs === 'pin' || user.needs === 'password-pin';
  const [password, setPassword] = React.useState('');
  const [pin, setPin] = React.useState('');
  const [scope, shake] = useShake<HTMLDivElement>();
  useAction('back', onBack);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const secret =
      askPassword && askPin ? `${password}/${pin}` : askPin ? pin : password;
    if (await onSubmit(secret)) return;
    setPassword('');
    setPin('');
    shake();
  };

  return (
    <form
      onSubmit={submit}
      className="mx-auto flex w-full max-w-xs flex-col items-center gap-4"
    >
      <SharedAvatar user={user} className="size-28 text-4xl sm:size-32" />
      <motion.div
        className="flex w-full flex-col items-center gap-4"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ ...SPRING, delay: 0.05 }}
      >
        <h1 data-ui="page-title" className="text-xl font-semibold">
          {user.user.Name}
        </h1>
        <div ref={scope} className="w-full space-y-3">
          {askPassword && (
            <PasswordInput
              label={t`Configuration password`}
              help={t`Needed to switch to this profile.`}
              autoFocus
              value={password}
              onValueChange={setPassword}
            />
          )}
          {askPin && (
            <TextInput
              label={t`PIN`}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus={!askPassword}
              value={pin}
              onValueChange={(v) => setPin(v.replace(/\D/g, '').slice(0, 12))}
            />
          )}
        </div>
        <ErrorLine error={error} />
        <Button
          type="submit"
          intent="white"
          className="w-full rounded-full"
          loading={busy}
          disabled={(askPassword && !password) || (askPin && pin.length < 4)}
        >
          <Trans>Continue</Trans>
        </Button>
        <LinkRow links={[{ label: t`Back`, onClick: onBack }]} />
      </motion.div>
    </form>
  );
}

/** A saved server whose users the picker can't list, which opens to sign in again. */
export interface ServerTile {
  server: SavedServer;
  state: 'signed-out' | 'unreachable';
}

export function UserPicker({
  users,
  servers = [],
  onPick,
  onOpenServer,
  links = [],
  onChangeServer,
}: {
  users: PickerUser[];
  servers?: ServerTile[];
  onPick: (user: PickerUser, secret?: string) => Promise<void>;
  onOpenServer?: (server: SavedServer) => void;
  links?: SignInLink[];
  onChangeServer?: () => void;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const mixed = users.some((u) => u.server) || servers.length > 0;
  // A lone user that needs a secret opens straight on its prompt.
  const [asking, setAsking] = React.useState<PickerUser | null>(
    users.length === 1 && users[0].needs && !mixed ? users[0] : null
  );
  // Back from a prompt returns focus to the user it was for.
  const left = React.useRef<string | null>(null);

  const pick = async (u: PickerUser, secret?: string) => {
    setBusy(pickerKey(u));
    setError(null);
    try {
      await onPick(u, secret);
      return true;
    } catch (err) {
      setError(secret ? t`That did not match. Try again.` : signInError(err));
      setBusy(null);
      return false;
    }
  };

  const choose = (u: PickerUser) => {
    setError(null);
    if (u.needs) setAsking(u);
    else void pick(u);
  };

  return (
    <Screen name="user-picker">
      {/* Takes the column's spacing, which a popped-out view would carry along. */}
      <div>
        <LayoutGroup>
          <AnimatePresence mode="popLayout" initial={false}>
            {asking ? (
              <motion.div key={`prompt-${pickerKey(asking)}`} {...FADE}>
                <SecretPrompt
                  user={asking}
                  busy={!!busy}
                  error={error}
                  onSubmit={(secret) => pick(asking, secret)}
                  onBack={() => {
                    left.current = pickerKey(asking);
                    setAsking(null);
                    setError(null);
                  }}
                />
              </motion.div>
            ) : (
              <motion.div key="grid" className="space-y-8" {...FADE}>
                <motion.h1
                  className="text-center text-2xl font-semibold"
                  {...RISE}
                >
                  <Trans>Who&apos;s watching?</Trans>
                </motion.h1>
                <motion.div
                  data-ui="user-picker"
                  data-nav-start
                  className="flex flex-wrap justify-center gap-6"
                  initial="hidden"
                  animate="shown"
                  variants={{
                    shown: { transition: { staggerChildren: 0.05 } },
                  }}
                >
                  {users.map((u) => {
                    const key = pickerKey(u);
                    return (
                      <motion.button
                        key={key}
                        ref={(el) => {
                          if (!el || left.current !== key) return;
                          left.current = null;
                          el.focus({ preventScroll: true });
                        }}
                        type="button"
                        disabled={!!busy}
                        onClick={() => choose(u)}
                        variants={TILE}
                        transition={SPRING}
                        whileTap={busy ? undefined : { scale: 0.96 }}
                        data-ui="user-picker-user"
                        data-focus="own"
                        className="group/user flex w-28 flex-col items-center sm:w-32"
                      >
                        <span
                          className={cn(
                            'flex w-full flex-col items-center gap-3 transition-opacity',
                            busy && busy !== key && 'opacity-40'
                          )}
                        >
                          <span
                            data-focus-frame
                            className="relative rounded-full transition-transform group-focus-visible/user:scale-110"
                          >
                            <SharedAvatar
                              user={u}
                              className={cn(
                                'size-24 text-3xl ring-2 ring-transparent transition group-hover/user:ring-white sm:size-28',
                                busy === key && 'animate-pulse ring-brand-400'
                              )}
                            />
                            {(u.needs === 'pin' ||
                              u.needs === 'password-pin') && (
                              <span className="absolute bottom-0 end-0 flex size-7 items-center justify-center rounded-full bg-gray-900 text-sm ring-2 ring-[--background]">
                                <BiLockAlt aria-label={t`Has a PIN`} />
                              </span>
                            )}
                          </span>
                          <span className="w-full text-center">
                            <span className="block truncate text-sm font-medium">
                              {u.user.Name}
                            </span>
                            {mixed && (
                              <span
                                data-ui="user-picker-server"
                                className="block truncate text-xs text-[--muted]"
                              >
                                {u.server?.name}
                              </span>
                            )}
                          </span>
                        </span>
                      </motion.button>
                    );
                  })}
                  {servers.map(({ server, state }) => (
                    <motion.button
                      key={`server|${server.base}`}
                      type="button"
                      disabled={!!busy}
                      onClick={() => onOpenServer?.(server)}
                      variants={TILE}
                      transition={SPRING}
                      data-ui="user-picker-server-tile"
                      data-focus="own"
                      className="group/user flex w-28 flex-col items-center gap-3 sm:w-32"
                    >
                      <span
                        data-focus-frame
                        className="rounded-full transition-transform group-focus-visible/user:scale-110"
                      >
                        <UserAvatar
                          name={server.name}
                          src={server.logo}
                          className="size-24 text-3xl opacity-60 ring-2 ring-transparent transition group-hover/user:ring-white sm:size-28"
                        />
                      </span>
                      <span className="w-full text-center">
                        <span className="block truncate text-sm font-medium">
                          {server.name}
                        </span>
                        <span className="block truncate text-xs text-[--muted]">
                          {state === 'signed-out' ? (
                            <Trans>Sign in</Trans>
                          ) : (
                            <Trans>Can’t reach</Trans>
                          )}
                        </span>
                      </span>
                    </motion.button>
                  ))}
                </motion.div>
                <ErrorLine error={error} />
                <LinkRow
                  links={[
                    ...links,
                    !!onChangeServer && {
                      label: t`Change server`,
                      onClick: onChangeServer,
                    },
                  ]}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </LayoutGroup>
      </div>
    </Screen>
  );
}

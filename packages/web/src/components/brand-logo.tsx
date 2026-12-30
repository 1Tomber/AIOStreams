import React from 'react';
import { currentHost } from '@/lib/hosts';
import { useServerInfo } from '@/lib/jellyfin/server-info';
import signInLogo from '../../c38/logo-still.png';
import { CachedImage } from './cached-image';

const PRODUCT = __STANDALONE__ ? './logo.png' : '/logo.png';

const onC38 = (logo: string | null) =>
  /^https:\/\/([a-z0-9-]+\.)?c38\.net\//.test(logo ?? '');

/**
 * c38: in the app's own renderer, the logos that the CSS shows elsewhere, as
 * pictures it can draw: the big one on the sign-in screens, whose first ones
 * have no server yet, and the wordmark in the menus.
 */
function drawnLogo(signIn: boolean, logo: string | null): string | null {
  if (!currentHost().renderer?.active) return null;
  if (signIn) return !logo || onC38(logo) ? signInLogo : null;
  return onC38(logo) ? './static/c38/c38-wordmark.svg' : null;
}

/** The configuration's logo, or the product's when it has none or it fails. */
export function BrandLogo({
  className,
  signIn = false,
}: {
  className?: string;
  signIn?: boolean;
}) {
  const { name, logo } = useServerInfo();
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [logo]);
  const shown = drawnLogo(signIn, logo) ?? logo;
  return (
    <CachedImage
      data-ui="brand-logo"
      src={shown && !failed ? shown : PRODUCT}
      alt={name ?? 'AIOStreams'}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

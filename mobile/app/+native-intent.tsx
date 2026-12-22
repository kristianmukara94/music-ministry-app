// Invite links: apccmma://sign-in?church=…&mode=… and https://<website>/login.html?church=…&mode=… (Universal Links / App Links) open the
// sign-in screen with the church code filled in and the tab chosen. A link never signs anyone in and never sets a church name.
import { LINK_HOST } from '@/config';
import { parseInviteLink } from '@/lib/auth/deepLink';
import { receiveInvite } from '@/state/app';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(path) ? path : `https://${LINK_HOST}${path.startsWith('/') ? '' : '/'}${path}`;
  const invite = parseInviteLink(absolute, LINK_HOST);
  if (!invite) return path;
  receiveInvite(invite);
  return '/sign-in';
}

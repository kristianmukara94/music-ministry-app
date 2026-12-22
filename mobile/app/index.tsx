import { Redirect } from 'expo-router';
import { landingTabFor } from '@/lib/auth/deepLink';
import { useApp } from '@/state/app';

/** The app's first address: the sign-in screen, or the tab the person signed in for (Plans, or Sync for Booth Sync). */
export default function Index() {
  const session = useApp((s) => s.session);
  const unlocked = useApp((s) => s.unlocked);
  if (!session || !unlocked) return <Redirect href="/sign-in" />;
  if (session.user.mustChangePassword) return <Redirect href="/change-password" />;
  return <Redirect href={landingTabFor(session.mode)} />;
}

import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AcceptInvitation } from './accept-invitation';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('invitationTitle'), robots: { index: false } };
}

/** Inside the signed-in area, so a visitor who is signed out is sent to sign in first. */
export default function InvitationPage() {
  return <AcceptInvitation />;
}

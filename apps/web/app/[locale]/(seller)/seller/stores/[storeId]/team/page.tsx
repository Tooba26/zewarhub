import { roleAllows, type Invitation, type Member, type StoreSummary } from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/ui/content';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { getCurrentUser } from '@/lib/session';
import { TeamManager } from './team-manager';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('team') };
}

async function load(storeId: string) {
  try {
    const store = await serverApi<StoreSummary>(`/v1/stores/${storeId}`);
    const canSee = roleAllows(store.role, 'staff.read');
    const canManage = roleAllows(store.role, 'staff.manage');
    const [members, invitations] = await Promise.all([
      canSee ? serverApi<Member[]>(`/v1/stores/${storeId}/members`) : Promise.resolve([]),
      canManage
        ? serverApi<Invitation[]>(`/v1/stores/${storeId}/invitations`)
        : Promise.resolve([]),
    ]);
    return { store, members, invitations, canSee, canManage };
  } catch (error) {
    // The API answers 404 for stores the visitor does not belong to, and so does this page.
    if (error instanceof ServerApiError && error.status === 404) notFound();
    throw error;
  }
}

export default async function TeamPage({ params }: Props) {
  const { storeId } = await params;
  const [t, user, data] = await Promise.all([
    getTranslations('seller'),
    getCurrentUser(),
    load(storeId),
  ]);
  if (!user) return null;

  return (
    <>
      <Breadcrumbs
        label={t('breadcrumb')}
        items={[{ label: t('navOverview'), href: '/seller' }, { label: data.store.name }]}
      />
      <div>
        <h1 className="t-title">{t('teamTitle', { store: data.store.name })}</h1>
        <p className="text-muted">{t('teamLead')}</p>
      </div>
      {data.canSee ? (
        <TeamManager
          storeId={storeId}
          members={data.members}
          invitations={data.invitations}
          canManage={data.canManage}
          currentUserId={user.id}
        />
      ) : (
        <p className="text-muted">{t('teamNoAccess')}</p>
      )}
    </>
  );
}

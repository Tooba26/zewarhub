import {
  roleAllows,
  type AiUsageToday,
  type AssistantThread,
  type StoreSummary,
} from '@zewarhub/contracts';
import { BotOff, Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { EmptyState } from '@/components/ui/feedback';
import { serverApi } from '@/lib/server-api';
import { AssistantView } from './assistant-view';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('ai');
  return { title: t('title') };
}

export default async function AssistantPage({ params }: Props) {
  const { storeId } = await params;
  const [t, store] = await Promise.all([
    getTranslations('ai'),
    serverApi<StoreSummary>(`/v1/stores/${storeId}`),
  ]);
  if (!roleAllows(store.role, 'analytics.read')) {
    return <EmptyState icon={Lock} title={t('noAccessTitle')} body={t('noAccessBody')} />;
  }
  const [usage, threads] = await Promise.all([
    serverApi<AiUsageToday>(`/v1/stores/${storeId}/ai/usage`),
    serverApi<AssistantThread[]>(`/v1/stores/${storeId}/ai/threads`),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted">{t('lead')}</p>
      </div>
      {usage.enabled ? (
        <AssistantView
          storeId={storeId}
          initialThreads={threads}
          initialThread={null}
          initialUsage={usage}
        />
      ) : (
        <EmptyState icon={BotOff} title={t('offTitle')} body={t('offBody')} />
      )}
    </div>
  );
}

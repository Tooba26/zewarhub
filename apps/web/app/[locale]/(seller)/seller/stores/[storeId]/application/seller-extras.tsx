'use client';

import type { DomainVerification } from '@zewarhub/contracts';
import { BadgeCheck, Copy, Globe, Scale } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { Case, GemChip } from '@/components/ui/content';
import { Alert, Badge } from '@/components/ui/feedback';
import { TextareaField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

/** One line of setup the seller copies into their DNS or website. */
function CopyRow({ label, value }: { label: string; value: string }) {
  const t = useTranslations('screening');
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <span className="t-small text-muted">{label}</span>
      <div className="bg-sunken flex items-center justify-between gap-2 rounded-lg px-3 py-2">
        <code dir="ltr" className="min-w-0 break-all">
          {value}
        </code>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('copyLabel', { label })}
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => {
              setCopied(true);
            });
          }}
        >
          <Copy aria-hidden className="size-4" />
          {copied ? t('copied') : t('copy')}
        </Button>
      </div>
    </div>
  );
}

/** How the seller proves the website they gave is theirs. A website is optional. */
export function DomainProof({
  storeId,
  initial,
}: {
  storeId: string;
  initial: DomainVerification;
}) {
  const t = useTranslations('screening');
  const action = useApiAction();
  const [proof, setProof] = useState(initial);
  const [notFound, setNotFound] = useState(false);

  async function check() {
    setNotFound(false);
    const result = await action.run(() =>
      apiRequest<DomainVerification>(`/v1/stores/${storeId}/domain-verification/check`, {
        body: {},
      }),
    );
    if (result) {
      setProof(result);
      setNotFound(!result.verifiedAt);
    }
  }

  return (
    <Case gem={proof.verifiedAt ? 'emerald' : 'sapphire'} className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <GemChip icon={proof.verifiedAt ? BadgeCheck : Globe} />
        <div className="min-w-0">
          <h2 className="t-heading">{t('proofTitle')}</h2>
          <p className="text-muted">
            <bdi dir="ltr">{proof.domain}</bdi>
          </p>
        </div>
        {proof.verifiedAt ? (
          <Badge tone="success" icon={BadgeCheck}>
            {t('proven')}
          </Badge>
        ) : null}
      </div>
      {proof.verifiedAt ? (
        <p className="text-muted">{t('proofDone')}</p>
      ) : (
        <>
          <p className="text-muted">{t('proofLead')}</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <p className="font-medium">{t('proofDns')}</p>
              <CopyRow label={t('txtName')} value={proof.txtName} />
              <CopyRow label={t('txtValue')} value={proof.txtValue} />
            </div>
            <div className="flex flex-col gap-2">
              <p className="font-medium">{t('proofFile')}</p>
              <CopyRow label={t('fileUrl')} value={proof.fileUrl} />
              <CopyRow label={t('fileContent')} value={proof.token} />
            </div>
          </div>
          {notFound ? <Alert tone="warning" title={t('proofNotFound')} /> : null}
          <div>
            <Button loading={action.pending} onClick={() => void check()}>
              {t('checkNow')}
            </Button>
          </div>
          <FormError code={action.error} />
        </>
      )}
    </Case>
  );
}

export function AppealForm({ storeId }: { storeId: string }) {
  const t = useTranslations('screening');
  const router = useRouter();
  const action = useApiAction();
  const [message, setMessage] = useState('');
  const [invalid, setInvalid] = useState(false);

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (message.trim().length < 20) {
      setInvalid(true);
      return;
    }
    const done = await action.run(() =>
      apiRequest(`/v1/stores/${storeId}/appeals`, { body: { message: message.trim() } }),
    );
    if (done) router.refresh();
  }

  return (
    <Case gem="amethyst" className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <GemChip icon={Scale} />
        <div>
          <h2 className="t-heading">{t('appealFormTitle')}</h2>
          <p className="text-muted">{t('appealFormLead')}</p>
        </div>
      </div>
      <ClientForm onSubmit={onSubmit} className="flex flex-col gap-3">
        <TextareaField
          label={t('appealMessage')}
          hint={t('appealMessageHint')}
          name="message"
          rows={4}
          required
          value={message}
          error={invalid ? t('appealTooShort') : undefined}
          onChange={(event) => {
            setMessage(event.target.value);
            setInvalid(false);
          }}
        />
        <div>
          <Button type="submit" loading={action.pending}>
            {t('sendAppeal')}
          </Button>
        </div>
        <FormError code={action.error} />
      </ClientForm>
    </Case>
  );
}

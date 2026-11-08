'use client';

import { ClientForm } from '@/components/ui/client-form';
import type { Invitation, Member } from '@zewarhub/contracts';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, DataTable, Td, Th } from '@/components/ui/content';
import { Alert, Badge } from '@/components/ui/feedback';
import { SelectField, TextField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { formatDate } from '@/lib/format';

type InvitableRole = 'MANAGER' | 'CATALOG_STAFF' | 'ANALYST';

export function TeamManager({
  storeId,
  members,
  invitations,
  canManage,
  currentUserId,
}: {
  storeId: string;
  members: Member[];
  invitations: Invitation[];
  canManage: boolean;
  currentUserId: string;
}) {
  const t = useTranslations('seller');
  const locale = useLocale();
  const router = useRouter();
  const invite = useApiAction();
  const change = useApiAction();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InvitableRole>('CATALOG_STAFF');
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function sendInvite(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await invite.run(() =>
      apiRequest(`/v1/stores/${storeId}/invitations`, { body: { email, role } }),
    );
    if (result !== undefined) {
      setSentTo(email);
      setEmail('');
      router.refresh();
    }
  }

  async function act(path: string) {
    const done = await change.run(async () => {
      await apiRequest(path, { method: 'DELETE' });
      return true;
    });
    if (done) router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <FormError code={change.error} />
      <DataTable caption={t('membersCaption')} scrollLabel={t('membersCaption')}>
        <thead>
          <tr>
            <Th>{t('memberName')}</Th>
            <Th>{t('memberEmail')}</Th>
            <Th>{t('memberRole')}</Th>
            <Th>{t('memberSince')}</Th>
            {canManage ? <Th>{t('actions')}</Th> : null}
          </tr>
        </thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.id} className="data-row">
              <Td>{member.name}</Td>
              <Td>
                <bdi dir="ltr">{member.email}</bdi>
              </Td>
              <Td>
                <Badge tone={member.role === 'OWNER' ? 'success' : 'neutral'}>
                  {t(`roles.${member.role}`)}
                </Badge>
              </Td>
              <Td>
                <time dateTime={member.joinedAt}>
                  {formatDate(new Date(member.joinedAt), locale)}
                </time>
              </Td>
              {canManage ? (
                <Td>
                  {member.role === 'OWNER' || member.userId === currentUserId ? null : (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('removeMember', { name: member.name })}
                      onClick={() => {
                        void act(`/v1/stores/${storeId}/members/${member.id}`);
                      }}
                    >
                      {t('remove')}
                    </Button>
                  )}
                </Td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </DataTable>

      {canManage ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <Case gem="amethyst" className="flex flex-col gap-4">
            <h2 className="t-heading">{t('inviteTitle')}</h2>
            <p className="text-muted">{t('inviteBody')}</p>
            {sentTo ? <Alert tone="success" title={t('inviteSent', { email: sentTo })} /> : null}
            <FormError code={invite.error} />
            <ClientForm onSubmit={sendInvite} className="flex flex-col gap-4">
              <TextField
                label={t('memberEmail')}
                type="email"
                dir="ltr"
                required
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
              />
              <SelectField
                label={t('memberRole')}
                value={role}
                onChange={(event) => {
                  setRole(event.target.value as InvitableRole);
                }}
              >
                <option value="MANAGER">{t('roles.MANAGER')}</option>
                <option value="CATALOG_STAFF">{t('roles.CATALOG_STAFF')}</option>
                <option value="ANALYST">{t('roles.ANALYST')}</option>
              </SelectField>
              <p className="t-small text-muted">{t(`roleHelp.${role}`)}</p>
              <Button type="submit" loading={invite.pending} className="self-end">
                {t('sendInvite')}
              </Button>
            </ClientForm>
          </Case>

          <Case gem="sapphire" className="flex flex-col gap-4">
            <h2 className="t-heading">{t('pendingTitle')}</h2>
            {invitations.length === 0 ? (
              <p className="text-muted">{t('pendingEmpty')}</p>
            ) : (
              <ul className="relative flex flex-col gap-2">
                {invitations.map((invitation) => (
                  <li
                    key={invitation.id}
                    className="data-row flex flex-wrap items-center justify-between gap-2 rounded-lg p-2"
                  >
                    <span className="flex flex-col">
                      <bdi dir="ltr">{invitation.email}</bdi>
                      <span className="t-small text-muted">
                        {t(`roles.${invitation.role}`)} ·{' '}
                        {t('expires', {
                          date: formatDate(new Date(invitation.expiresAt), locale),
                        })}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('cancelInvite', { email: invitation.email })}
                      onClick={() => {
                        void act(`/v1/stores/${storeId}/invitations/${invitation.id}`);
                      }}
                    >
                      {t('cancel')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Case>
        </div>
      ) : null}
    </div>
  );
}

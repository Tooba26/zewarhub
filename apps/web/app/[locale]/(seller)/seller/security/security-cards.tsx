'use client';

import { ClientForm } from '@/components/ui/client-form';
import {
  CircleCheck,
  Copy,
  KeyRound,
  MonitorSmartphone,
  ShieldCheck,
  Smartphone,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { renderSVG } from 'uqr';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, GemChip, type Gem } from '@/components/ui/content';
import { Alert, Badge } from '@/components/ui/feedback';
import { TextField } from '@/components/ui/field';
import { apiRequest } from '@/lib/api-client';
import { MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';

function Card({
  title,
  gem,
  icon,
  children,
}: {
  title: string;
  gem: Gem;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Case gem={gem} className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <GemChip icon={icon} />
        <h2 className="t-heading">{title}</h2>
      </div>
      {children}
    </Case>
  );
}

function secretFromUri(uri: string): string {
  try {
    return new URL(uri).searchParams.get('secret') ?? '';
  } catch {
    return '';
  }
}

type Stage =
  | { name: 'idle' }
  | { name: 'password'; purpose: 'enable' | 'disable' }
  | { name: 'scan'; totpURI: string; backupCodes: string[] }
  | { name: 'done' };

export function TwoFactorCard({ enabled, email }: { enabled: boolean; email: string }) {
  const t = useTranslations('seller');
  const { pending, error, run } = useApiAction();
  const [stage, setStage] = useState<Stage>({ name: 'idle' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');

  async function submitPassword(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stage.name !== 'password') return;
    if (stage.purpose === 'disable') {
      const result = await run(() =>
        apiRequest('/v1/auth/two-factor/disable', { body: { password } }),
      );
      if (result !== undefined) window.location.reload();
      return;
    }
    const result = await run(() =>
      apiRequest<{ totpURI: string; backupCodes: string[] }>('/v1/auth/two-factor/enable', {
        body: { password, issuer: 'ZewarHub' },
      }),
    );
    setPassword('');
    if (result) setStage({ name: 'scan', ...result });
  }

  async function submitCode(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await run(() =>
      apiRequest('/v1/auth/two-factor/verify-totp', { body: { code: code.trim() } }),
    );
    if (result !== undefined) setStage({ name: 'done' });
  }

  const status = enabled || stage.name === 'done';

  return (
    <Card title={t('twoFactorTitle')} gem="sapphire" icon={ShieldCheck}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={status ? 'success' : 'warning'} icon={status ? ShieldCheck : undefined}>
          {status ? t('twoFactorOnBadge') : t('twoFactorOffBadge')}
        </Badge>
      </div>
      <p className="text-muted">{t('twoFactorBody')}</p>
      <FormError code={error} />

      {stage.name === 'idle' ? (
        <Button
          variant={enabled ? 'ghost' : 'primary'}
          className="self-start"
          onClick={() => {
            setStage({ name: 'password', purpose: enabled ? 'disable' : 'enable' });
          }}
        >
          {enabled ? t('twoFactorDisable') : t('twoFactorEnable')}
        </Button>
      ) : null}

      {stage.name === 'password' ? (
        <ClientForm onSubmit={submitPassword} className="flex flex-col gap-4">
          <TextField
            label={t('confirmPassword')}
            type="password"
            dir="ltr"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setStage({ name: 'idle' });
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              loading={pending}
              variant={stage.purpose === 'disable' ? 'danger' : 'primary'}
            >
              {stage.purpose === 'disable' ? t('twoFactorDisable') : t('continue')}
            </Button>
          </div>
        </ClientForm>
      ) : null}

      {stage.name === 'scan' ? (
        <div className="flex flex-col gap-5">
          <ol className="flex list-decimal flex-col gap-2 ps-5">
            <li>{t('scanStep')}</li>
            <li>{t('backupStep')}</li>
            <li>{t('codeStep')}</li>
          </ol>
          <div className="flex flex-wrap items-start gap-5">
            {/* Rendered locally. The secret never leaves the browser for a QR service. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URI, not a hosted image */}
            <img
              src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(stage.totpURI, { border: 2 }))}`}
              alt={t('qrAlt', { email })}
              width={176}
              height={176}
              className="rounded-lg bg-white p-1"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="t-small text-muted">{t('manualKey')}</p>
              <code dir="ltr" className="figure break-all">
                {secretFromUri(stage.totpURI)}
              </code>
            </div>
          </div>
          <div>
            <p className="font-medium">{t('backupCodes')}</p>
            <ul dir="ltr" className="figure bg-sunken mt-2 grid grid-cols-2 gap-1 rounded-lg p-3">
              {stage.backupCodes.map((backup) => (
                <li key={backup}>{backup}</li>
              ))}
            </ul>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2"
              onClick={() => {
                void navigator.clipboard.writeText(stage.backupCodes.join('\n'));
              }}
            >
              <Copy aria-hidden className="size-3.5" />
              {t('copyCodes')}
            </Button>
          </div>
          <ClientForm onSubmit={submitCode} className="flex flex-col gap-4">
            <TextField
              label={t('authenticatorCode')}
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
              }}
            />
            <Button type="submit" loading={pending} className="self-end">
              {t('turnOn')}
            </Button>
          </ClientForm>
        </div>
      ) : null}

      {stage.name === 'done' ? <Alert tone="success" title={t('twoFactorDone')} /> : null}
    </Card>
  );
}

export function ChangePasswordCard() {
  const t = useTranslations('seller');
  const { pending, error, run } = useApiAction();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (next.length < MIN_PASSWORD_LENGTH) {
      setTooShort(true);
      return;
    }
    const result = await run(() =>
      apiRequest('/v1/auth/change-password', {
        body: { currentPassword: current, newPassword: next, revokeOtherSessions: true },
      }),
    );
    if (result !== undefined) {
      setDone(true);
      setCurrent('');
      setNext('');
    }
  }

  return (
    <Card title={t('passwordTitle')} gem="amethyst" icon={KeyRound}>
      <FormError code={error} />
      {done ? <Alert tone="success" title={t('passwordChanged')} /> : null}
      <ClientForm onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField
          label={t('currentPassword')}
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={current}
          onChange={(event) => {
            setCurrent(event.target.value);
          }}
        />
        <TextField
          label={t('newPassword')}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          required
          hint={t('passwordHint')}
          error={tooShort ? t('passwordTooShort') : undefined}
          value={next}
          onChange={(event) => {
            setNext(event.target.value);
            setTooShort(false);
          }}
        />
        <Button type="submit" variant="secondary" loading={pending} className="self-end">
          {t('changePassword')}
        </Button>
      </ClientForm>
    </Card>
  );
}

export function SessionsCard() {
  const t = useTranslations('seller');
  const { pending, error, run } = useApiAction();
  const [done, setDone] = useState(false);

  async function revokeOthers() {
    const result = await run(() => apiRequest('/v1/auth/revoke-other-sessions', { body: {} }));
    if (result !== undefined) setDone(true);
  }

  return (
    <Card title={t('sessionsTitle')} gem="emerald" icon={MonitorSmartphone}>
      <p className="text-muted">{t('sessionsBody')}</p>
      <FormError code={error} />
      {done ? (
        <p className="text-success flex items-center gap-2">
          <CircleCheck aria-hidden className="size-4" />
          {t('sessionsRevoked')}
        </p>
      ) : (
        <Button
          variant="secondary"
          loading={pending}
          className="self-start"
          onClick={() => {
            void revokeOthers();
          }}
        >
          {t('revokeOthers')}
        </Button>
      )}
    </Card>
  );
}

/** Accepts 03001234567, 0300-1234567 or +923001234567, and sends the international form. */
function toInternational(input: string): string {
  const digits = input.replace(/[^\d+]/g, '');
  if (digits.startsWith('+92')) return digits;
  if (digits.startsWith('92')) return `+${digits}`;
  if (digits.startsWith('0')) return `+92${digits.slice(1)}`;
  return digits;
}

export function PhoneCard({
  phoneNumber,
  verified,
}: {
  phoneNumber: string | null;
  verified: boolean;
}) {
  const t = useTranslations('seller');
  const { pending, error, run } = useApiAction();
  const [number, setNumber] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [done, setDone] = useState(false);

  async function sendCode(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const phone = toInternational(number);
    const sent = await run(async () => {
      await apiRequest('/v1/auth/phone-number/send-otp', { body: { phoneNumber: phone } });
      return true;
    });
    if (sent) setSentTo(phone);
  }

  async function verify(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sentTo) return;
    const ok = await run(async () => {
      await apiRequest('/v1/auth/phone-number/verify', {
        body: { phoneNumber: sentTo, code: code.trim(), updatePhoneNumber: true },
      });
      return true;
    });
    if (ok) setDone(true);
  }

  const current = done ? sentTo : verified ? phoneNumber : null;

  return (
    <Card title={t('phoneTitle')} gem="ruby" icon={Smartphone}>
      <p className="text-muted">{t('phoneBody')}</p>
      {current ? (
        <p className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="figure">
            {current}
          </bdi>
          <Badge tone="success" icon={ShieldCheck}>
            {t('phoneVerified')}
          </Badge>
        </p>
      ) : null}
      <FormError code={error === 'BAD_REQUEST' ? 'VALIDATION_FAILED' : error} />
      {done ? null : sentTo ? (
        <ClientForm onSubmit={verify} className="flex flex-col gap-4">
          <p>{t('phoneCodeSent', { number: sentTo })}</p>
          <TextField
            label={t('phoneCode')}
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
            }}
          />
          <Button type="submit" loading={pending} className="self-end">
            {t('phoneVerify')}
          </Button>
        </ClientForm>
      ) : (
        <ClientForm onSubmit={sendCode} className="flex flex-col gap-4">
          <TextField
            label={current ? t('phoneChange') : t('phoneNumber')}
            type="tel"
            dir="ltr"
            autoComplete="tel"
            placeholder="0300 1234567"
            hint={t('phoneHint')}
            required
            value={number}
            onChange={(event) => {
              setNumber(event.target.value);
            }}
          />
          <Button type="submit" variant="secondary" loading={pending} className="self-end">
            {t('phoneSend')}
          </Button>
        </ClientForm>
      )}
    </Card>
  );
}

'use client';

import {
  METALS,
  type Metal,
  type MetalRate,
  type PlatformSettings,
  type RateUnit,
} from '@zewarhub/contracts';
import { Coins, Save } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { SelectField, TextField } from '@/components/ui/field';
import { Alert } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

/** Rupees as typed (commas allowed) to paisa, or null when it is not a positive amount. */
export function toPaisa(text: string): number | null {
  const clean = text.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const paisa = Math.round(Number(clean) * 100);
  return paisa > 0 ? paisa : null;
}

/** Enter a rate for pure metal. Prices that follow it are recalculated in the background. */
export function RateForm({ canEdit }: { canEdit: boolean }) {
  const t = useTranslations('rates');
  const router = useRouter();
  const [metal, setMetal] = useState<Metal>('GOLD');
  const [unit, setUnit] = useState<RateUnit>('TOLA');
  const [price, setPrice] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [saved, setSaved] = useState(false);
  const save = useApiAction();

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const priceMinor = toPaisa(price);
    setInvalid(priceMinor === null);
    setSaved(false);
    if (priceMinor === null) return;
    const done = await save.run(() =>
      apiRequest<MetalRate[]>('/v1/admin/pricing/rates', { body: { metal, unit, priceMinor } }),
    );
    if (done) {
      setPrice('');
      setSaved(true);
      router.refresh();
    }
  }

  if (!canEdit) return <p className="t-small text-muted">{t('adminsOnly')}</p>;

  return (
    <Case gem="gold" className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <GemChip icon={Coins} />
        <div>
          <h2 className="t-heading">{t('enterTitle')}</h2>
          <p className="t-small text-muted">{t('enterLead')}</p>
        </div>
      </div>
      <form
        onSubmit={(e) => void submit(e)}
        className="grid gap-3 sm:grid-cols-[1fr_1fr_1.4fr_auto] sm:items-end"
        noValidate
      >
        <SelectField
          label={t('metal')}
          value={metal}
          onChange={(e) => {
            setMetal(e.target.value as Metal);
          }}
        >
          {METALS.map((m) => (
            <option key={m} value={m}>
              {t(`metals.${m}`)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('unit')}
          value={unit}
          onChange={(e) => {
            setUnit(e.target.value as RateUnit);
          }}
        >
          <option value="TOLA">{t('perTola')}</option>
          <option value="GRAM">{t('perGram')}</option>
        </SelectField>
        <TextField
          label={t('price')}
          hint={t('priceHint')}
          inputMode="decimal"
          dir="ltr"
          value={price}
          error={invalid ? t('priceInvalid') : undefined}
          onChange={(e) => {
            setPrice(e.target.value);
          }}
        />
        <Button type="submit" loading={save.pending}>
          <Save aria-hidden className="size-4" />
          {t('save')}
        </Button>
      </form>
      {save.error ? <Alert tone="danger" title={t('failed')} /> : null}
      {saved ? <Alert tone="success" title={t('saved')} /> : null}
    </Case>
  );
}

/** The tola and the allowed age of a rate. Changing the tola never changes stored weights. */
export function SettingsForm({
  initial,
  canEdit,
}: {
  initial: PlatformSettings;
  canEdit: boolean;
}) {
  const t = useTranslations('rates');
  const router = useRouter();
  const [tola, setTola] = useState((initial.tolaMg / 1000).toFixed(3));
  const [hours, setHours] = useState(String(initial.rateMaxAgeHours));
  const [saved, setSaved] = useState(false);
  const save = useApiAction();
  const tolaMg = Math.round(Number(tola) * 1000);
  const maxAge = Number(hours);
  const tolaOk = Number.isFinite(tolaMg) && tolaMg >= 11_000 && tolaMg <= 12_000;
  const hoursOk = Number.isInteger(maxAge) && maxAge >= 1 && maxAge <= 168;

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    if (!tolaOk || !hoursOk) return;
    const done = await save.run(() =>
      apiRequest<PlatformSettings>('/v1/admin/pricing/settings', {
        method: 'PUT',
        body: { tolaMg, rateMaxAgeHours: maxAge },
      }),
    );
    if (done) {
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <Case gem="jade" className="flex flex-col gap-4">
      <div>
        <h2 className="t-heading">{t('settingsTitle')}</h2>
        <p className="t-small text-muted">{t('settingsLead')}</p>
      </div>
      <form
        onSubmit={(e) => void submit(e)}
        className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        noValidate
      >
        <TextField
          label={t('tola')}
          hint={t('tolaHint')}
          inputMode="decimal"
          dir="ltr"
          value={tola}
          disabled={!canEdit}
          error={tolaOk ? undefined : t('tolaInvalid')}
          onChange={(e) => {
            setTola(e.target.value);
          }}
        />
        <TextField
          label={t('maxAge')}
          hint={t('maxAgeHint')}
          inputMode="numeric"
          dir="ltr"
          value={hours}
          disabled={!canEdit}
          error={hoursOk ? undefined : t('maxAgeInvalid')}
          onChange={(e) => {
            setHours(e.target.value);
          }}
        />
        {canEdit ? (
          <Button
            type="submit"
            variant="secondary"
            loading={save.pending}
            disabled={!tolaOk || !hoursOk}
          >
            <Save aria-hidden className="size-4" />
            {t('saveSettings')}
          </Button>
        ) : null}
      </form>
      {save.error ? <Alert tone="danger" title={t('failed')} /> : null}
      {saved ? <Alert tone="success" title={t('settingsSaved')} /> : null}
    </Case>
  );
}

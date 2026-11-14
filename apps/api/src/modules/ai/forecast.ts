import { addDays, type DataSource, type Forecast, type ForecastDays } from '@zewarhub/contracts';
import type { TenantTx } from '../../platform/tenancy/tenant-db.js';
import { chooseSource, dailyRows, storeClock } from '../analytics/report-data.js';

/** Days of history the forecast reads: four of each weekday. */
export const HISTORY_DAYS = 28;

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/**
 * A deliberately simple, explainable forecast: each future day is the average of the same weekday
 * over the last four full weeks. No AI is involved, so the same history always gives the same
 * numbers, and the method is named wherever the result is shown.
 */
export function weekdayAverage(
  history: { day: string; value: number }[],
  firstDay: string,
  days: number,
): { day: string; value: number }[] {
  const byWeekday = new Map<number, number[]>();
  for (const point of history) {
    const list = byWeekday.get(weekday(point.day)) ?? [];
    list.push(point.value);
    byWeekday.set(weekday(point.day), list);
  }
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(firstDay, i);
    const values = byWeekday.get(weekday(day)) ?? [];
    const mean = values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
    // Refund-heavy weeks can average below zero; a forecast of negative sales means nothing.
    return { day, value: Math.max(0, Math.round(mean)) };
  });
}

/** The forecast for a store, from its daily totals, starting tomorrow in the store's own dates. */
export async function storeForecast(
  tx: TenantTx,
  storeId: string,
  metric: 'revenue' | 'orders',
  days: ForecastDays,
  allowSeed: boolean,
): Promise<Forecast> {
  const clock = await storeClock(tx, storeId);
  const today = clock?.today ?? new Date().toISOString().slice(0, 10);
  const basedOn = { from: addDays(today, -HISTORY_DAYS), to: addDays(today, -1) };
  const source: DataSource | null = await chooseSource(tx, storeId, allowSeed);
  const history = source
    ? (await dailyRows(tx, storeId, source, basedOn)).map((row) => ({
        day: row.day,
        value: metric === 'revenue' ? row.revenueMinor : row.orders,
      }))
    : [];
  const points = weekdayAverage(history, addDays(today, 1), days);
  return {
    metric,
    method: 'weekday-average-4w',
    basedOn,
    dataSource: source,
    points,
    total: points.reduce((sum, p) => sum + p.value, 0),
  };
}

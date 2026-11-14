import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { ORIGIN, sellerWithStore } from './stores-api.js';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

const CSV = [
  'product_ref,type,title_en,title_ur,sku,price,metal,purity,net_weight_g',
  'ring,fine,Polki ring,پولکی انگوٹھی,AN-RING-1,85000,GOLD,22K,10',
  'set,fine,Bridal set,دلہن سیٹ,AN-SET-1,450000,GOLD,22K,45',
  'studs,fine,Silver studs,,AN-STUD-1,6500,SILVER,925,4',
].join('\r\n');

/** Products through the CSV import API, then demo sales through the seed command. */
export async function seededStore(page: Page, label: string) {
  const seller = await sellerWithStore(page, label, 'Noor Analytics');
  const checked = await page.request.post(`/api/v1/stores/${seller.storeId}/imports`, {
    data: CSV,
    headers: { origin: ORIGIN, 'content-type': 'text/csv' },
  });
  expect(checked.status()).toBe(201);
  const { id } = (await checked.json()) as { id: string };
  const committed = await page.request.post(
    `/api/v1/stores/${seller.storeId}/imports/${id}/commit`,
    { headers: { origin: ORIGIN } },
  );
  expect(committed.status()).toBe(200);
  execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'api',
      'node',
      'dist/scripts/seed-demo.js',
      seller.storeId,
      '--days=120',
      '--seed=0.3',
    ],
    { cwd: REPO_ROOT, stdio: 'pipe' },
  );
  return seller;
}

import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { signIn, signUpAndVerify, uniqueEmail, verifyPhone } from './accounts.js';

export const ORIGIN = process.env['E2E_BASE_URL'] ?? 'http://localhost:3000';
export const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer\n%%EOF\n');

/** Calls the API through the web app's proxy, with the browser context's own session. */
export const write = (
  request: APIRequestContext,
  method: 'post' | 'patch',
  path: string,
  data: object,
) => request[method](`/api${path}`, { data, headers: { origin: ORIGIN } });

let counter = 0;
export const uniqueCnic = () =>
  `42101-${String((Date.now() + (counter += 1)) % 1e7).padStart(7, '0')}-3`;

/** A seller with a verified phone and a new draft store, looking at its application. */
export async function sellerWithStore(page: Page, label: string, storeName: string) {
  const email = uniqueEmail(label);
  await signUpAndVerify(page, email, 'Ayesha Khan');
  await signIn(page, email);
  await expect(page).toHaveURL(/\/en\/seller$/);
  await verifyPhone(page);
  await page.goto('/en/seller');
  await page.getByLabel('Store name').fill(storeName);
  await page.getByRole('button', { name: 'Start store' }).click();
  await page
    .getByRole('link', { name: /Continue application/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Store application' })).toBeVisible();
  const storeId = /stores\/([0-9a-f-]{36})\//.exec(page.url())?.[1] ?? '';
  expect(storeId).not.toBe('');
  return { email, storeId };
}

/** Fills a whole application through the API, for tests that look at what comes after. */
export async function fillByApi(
  request: APIRequestContext,
  storeId: string,
  options: { cnic?: string; website?: string } = {},
) {
  const documents: { kind: string; fileId: string }[] = [];
  for (const kind of ['CNIC_FRONT', 'CNIC_BACK', 'PROOF_OF_ADDRESS']) {
    const ticket = (await (
      await write(request, 'post', `/v1/stores/${storeId}/files`, {
        purpose: 'VERIFICATION_DOCUMENT',
        fileName: `${kind.toLowerCase()}.pdf`,
        contentType: 'application/pdf',
        sizeBytes: PDF.length,
      })
    ).json()) as { fileId: string; url: string; fields: Record<string, string> };
    const form = new FormData();
    for (const [key, value] of Object.entries(ticket.fields)) form.append(key, value);
    form.append('file', new Blob([PDF], { type: 'application/pdf' }));
    expect((await fetch(ticket.url, { method: 'POST', body: form })).ok).toBe(true);
    await write(request, 'post', `/v1/stores/${storeId}/files/${ticket.fileId}/complete`, {});
    await expect
      .poll(
        async () =>
          (
            (await (
              await request.get(`/api/v1/stores/${storeId}/files/${ticket.fileId}`)
            ).json()) as {
              status: string;
            }
          ).status,
        { timeout: 30_000 },
      )
      .toBe('CLEAN');
    documents.push({ kind, fileId: ticket.fileId });
  }
  const saved = await write(request, 'patch', `/v1/stores/${storeId}/application`, {
    version: 0,
    storeTypes: ['FINE_JEWELLERY'],
    legalName: `Zarqa Gold House ${String(Date.now()).slice(-5)}`,
    businessKind: 'SOLE_PROPRIETOR',
    description: 'Hand-finished 22K bridal sets from a family workshop in Karachi.',
    province: 'SINDH',
    city: 'Karachi',
    addressLine: 'Shop 4, Zainab Market',
    hasPhysicalShop: true,
    contactPhone: `+9221${String(Date.now()).slice(-8)}`,
    contactEmail: `shop${String(Date.now()).slice(-6)}@zarqa.example`,
    cnic: options.cnic ?? uniqueCnic(),
    ...(options.website ? { website: options.website } : {}),
    documents,
  });
  expect(saved.status()).toBe(200);
  return (await saved.json()) as { version: number };
}

export async function submitByApi(request: APIRequestContext, storeId: string, version: number) {
  const response = await write(request, 'post', `/v1/stores/${storeId}/application/submit`, {
    version,
    declaration: true,
  });
  expect(response.status()).toBe(200);
}

/** A staff status change through the API, for setup. Staff screens are tested separately. */
export async function moveByApi(request: APIRequestContext, storeId: string, body: object) {
  const response = await write(request, 'post', `/v1/admin/stores/${storeId}/transitions`, body);
  expect(response.status(), await response.text()).toBe(200);
}

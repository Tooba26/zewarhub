import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Application } from '@zewarhub/contracts';
import type pg from 'pg';
import request from 'supertest';
import { secretFromUri, totp } from './totp.js';
import { createStore, createUser, ORIGIN, PASSWORD, signInAgain, type TestUser } from './users.js';

export const COMPLETE = {
  storeTypes: ['FINE_JEWELLERY'],
  legalName: 'Noor Jewellers (Pvt) Ltd',
  businessKind: 'COMPANY',
  description: 'Family goldsmiths in Lahore since 1987, making bridal sets to order.',
  province: 'PUNJAB',
  city: 'Lahore',
  addressLine: 'Shop 12, Anarkali Bazaar',
  hasPhysicalShop: true,
  contactEmail: 'shop@noor.example',
};

let phoneCounter = 0;
/** A unique Pakistani mobile number for each call. */
export const uniquePhone = () =>
  `+92300${String((Date.now() + (phoneCounter += 1)) % 1e7).padStart(7, '0')}`;
let cnicCounter = 0;
export const uniqueCnic = () =>
  `35202${String((Date.now() + (cnicCounter += 1)) % 1e7).padStart(7, '0')}1`;

/** Shared setup for application, review and screening tests. */
export function reviewKit(app: () => NestExpressApplication, db: () => pg.Client) {
  const as = (user: TestUser) => ({
    get: (path: string) => request(app().getHttpServer()).get(path).set('Cookie', user.cookies),
    post: (path: string, body: object = {}) =>
      request(app().getHttpServer())
        .post(path)
        .set('origin', ORIGIN)
        .set('Cookie', user.cookies)
        .send(body),
    patch: (path: string, body: object) =>
      request(app().getHttpServer())
        .patch(path)
        .set('origin', ORIGIN)
        .set('Cookie', user.cookies)
        .send(body),
  });

  async function staff(label: string, role: 'REVIEWER' | 'ADMIN'): Promise<TestUser> {
    const user = await createUser(app(), db(), label);
    const enabled = await as(user)
      .post('/v1/auth/two-factor/enable', { password: PASSWORD })
      .expect(200);
    const secret = secretFromUri((enabled.body as { totpURI: string }).totpURI);
    await as(user)
      .post('/v1/auth/two-factor/verify-totp', { code: totp(secret) })
      .expect(200);
    await db().query(`UPDATE users SET platform_role = $2 WHERE id = $1`, [user.id, role]);
    return signInAgain(app(), user, secret);
  }

  /** A checked document, written directly: the scanning pipeline has its own tests. */
  async function cleanFile(
    storeId: string,
    userId: string,
    sha256 = randomUUID().replace(/-/g, ''),
  ) {
    const id = randomUUID();
    await db().query(
      `INSERT INTO stored_files (id, store_id, uploaded_by, purpose, file_name, declared_type,
         size_bytes, status, sha256, storage_key)
       VALUES ($1, $2, $3, 'VERIFICATION_DOCUMENT', $4, 'application/pdf', 100, 'CLEAN', $5, $6)`,
      [id, storeId, userId, `${id}.pdf`, sha256, `documents/${storeId}/${id}`],
    );
    return id;
  }

  /**
   * An owner with a complete application, ready to submit. Every identifier is unique unless the
   * test passes the one it wants shared.
   */
  async function readyStore(
    label: string,
    options: {
      cnic?: string;
      ownerPhone?: string;
      contactPhone?: string;
      website?: string;
      sha256?: string;
      name?: string;
    } = {},
  ) {
    const owner = await createUser(app(), db(), label);
    const storeId = await createStore(
      app(),
      owner,
      options.name ?? `${label} ${randomUUID().slice(0, 6)}`,
    );
    await db().query(
      `UPDATE users SET phone_number = $2, phone_number_verified = true WHERE id = $1`,
      [owner.id, options.ownerPhone ?? uniquePhone()],
    );
    const documents = [
      { kind: 'CNIC_FRONT', fileId: await cleanFile(storeId, owner.id, options.sha256) },
      { kind: 'CNIC_BACK', fileId: await cleanFile(storeId, owner.id) },
      { kind: 'PROOF_OF_ADDRESS', fileId: await cleanFile(storeId, owner.id) },
    ];
    const saved = await as(owner)
      .patch(`/v1/stores/${storeId}/application`, {
        ...COMPLETE,
        legalName: `${label} Traders ${randomUUID().slice(0, 6)}`,
        contactEmail: `${randomUUID().slice(0, 8)}@shop.example`,
        contactPhone: options.contactPhone ?? uniquePhone(),
        ...(options.website ? { website: options.website } : {}),
        version: 0,
        cnic: options.cnic ?? uniqueCnic(),
        documents,
      })
      .expect(200);
    return { owner, storeId, application: saved.body as Application };
  }

  const submit = (owner: TestUser, storeId: string, version: number) =>
    as(owner)
      .post(`/v1/stores/${storeId}/application/submit`, { version, declaration: true })
      .expect(200);

  const move = (user: TestUser, storeId: string, body: object) =>
    as(user).post(`/v1/admin/stores/${storeId}/transitions`, body);

  return { as, staff, cleanFile, readyStore, submit, move };
}

import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PUBLIC_READS_PER_MINUTE,
  StorefrontService,
} from '../src/modules/storefront/storefront.service.js';
import { createTestApp } from './helpers.js';
import { ownerDb } from './users.js';

/**
 * Checks from the M11 security review, kept as tests so a later change cannot quietly undo them.
 */

/** Tables without row-level security, each for a reason. Anything else must have it. */
const NO_RLS = new Set([
  '_prisma_migrations', // migration history, owner role only
  'users', // identity: reached through Better Auth and the session, never by store
  'accounts',
  'sessions',
  'verifications',
  'two_factors',
  'audit_logs', // append-only for the app role; read only by staff tools
  'outbox_events', // the relay's queue, no store data beyond IDs in payloads
  'processed_events',
]);

/** Records the application may add to but never change or remove. */
const APPEND_ONLY = ['audit_logs', 'metal_rates', 'price_calculations', 'ai_usage'];
/** Records the application may change but never delete. */
const NEVER_DELETED = ['ai_disclosure_disputes', 'report_exports', 'enquiries'];

describe('security review checks', () => {
  let app: NestExpressApplication;
  let db: pg.Client;

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('puts row-level security on every table that holds store data', async () => {
    const { rows } = await db.query<{
      table: string;
      rls: boolean;
      store: boolean;
      policies: number;
    }>(`
      SELECT c.relname AS table, c.relrowsecurity AS rls,
             EXISTS (SELECT 1 FROM information_schema.columns k
                      WHERE k.table_schema = 'public' AND k.table_name = c.relname
                        AND k.column_name = 'store_id') AS store,
             (SELECT COUNT(*)::int FROM pg_policies p WHERE p.tablename = c.relname) AS policies
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'`);
    const unprotected = rows
      .filter((r) => !r.rls)
      .map((r) => r.table)
      .sort();
    expect(unprotected).toEqual([...NO_RLS].sort());
    expect(rows.filter((r) => r.store && (!r.rls || r.policies === 0)).map((r) => r.table)).toEqual(
      [],
    );
  });

  it('runs the application as a role that cannot step around those rules', async () => {
    const { rows } = await db.query<{ super: boolean; bypass: boolean; owned: number }>(`
      SELECT r.rolsuper AS super, r.rolbypassrls AS bypass,
             (SELECT COUNT(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'public' AND c.relowner = r.oid) AS owned
        FROM pg_roles r WHERE r.rolname = 'zewar_app'`);
    expect(rows[0]).toEqual({ super: false, bypass: false, owned: 0 });
  });

  it('keeps history tables append-only and decisions undeletable', async () => {
    const can = async (table: string, privilege: string) =>
      (
        await db.query<{ ok: boolean }>(`SELECT has_table_privilege('zewar_app', $1, $2) AS ok`, [
          `public.${table}`,
          privilege,
        ])
      ).rows[0]?.ok;
    for (const table of APPEND_ONLY) {
      expect([table, await can(table, 'UPDATE'), await can(table, 'DELETE')]).toEqual([
        table,
        false,
        false,
      ]);
    }
    for (const table of NEVER_DELETED) {
      expect([table, await can(table, 'DELETE')]).toEqual([table, false]);
    }
  });

  it('sends strict security headers from the API', async () => {
    const res = await request(app.getHttpServer()).get('/v1/meta').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('hides staff routes and refuses anonymous store routes', async () => {
    await request(app.getHttpServer()).get('/v1/admin/review-queue').expect(401);
    await request(app.getHttpServer())
      .get('/v1/stores/00000000-0000-0000-0000-000000000001/analytics')
      .expect(401);
  });

  it('limits public page reads per address', async () => {
    const storefront = app.get(StorefrontService);
    const ip = `203.0.113.${String(Date.now() % 250)}`;
    for (let i = 0; i < PUBLIC_READS_PER_MINUTE; i += 1) await storefront.throttle(ip);
    await expect(storefront.throttle(ip)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    // Another address is unaffected.
    await expect(storefront.throttle('198.51.100.7')).resolves.toBeUndefined();
  });
});

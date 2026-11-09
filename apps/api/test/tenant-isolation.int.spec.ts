import { RequestMethod, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createTestApp } from './helpers.js';
import { createStore, createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

const METHOD_NAMES: Partial<Record<RequestMethod, 'get' | 'post' | 'patch' | 'put' | 'delete'>> = {
  [RequestMethod.GET]: 'get',
  [RequestMethod.POST]: 'post',
  [RequestMethod.PATCH]: 'patch',
  [RequestMethod.PUT]: 'put',
  [RequestMethod.DELETE]: 'delete',
};

const SOME_UUID = '01970000-0000-7000-8000-000000000000';

describe('tenant isolation', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  let alice: TestUser;
  let bob: TestUser;
  let aliceStore: string;
  let bobStore: string;

  beforeAll(async () => {
    app = await createTestApp({ imports: [DiscoveryModule] }, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
    alice = await createUser(app, db, 'alice');
    bob = await createUser(app, db, 'bob');
    aliceStore = await createStore(app, alice, 'Alice Gold');
    bobStore = await createStore(app, bob, 'Bob Silver');
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  /** Every route whose path contains `:storeId`, found from the running application. */
  function storeRoutes() {
    const discovery = app.get(DiscoveryService, { strict: false });
    const scanner = new MetadataScanner();
    const routes: { method: 'get' | 'post' | 'patch' | 'put' | 'delete'; path: string }[] = [];
    for (const wrapper of discovery.getControllers()) {
      const controller = wrapper.metatype as Type | undefined;
      if (!controller) continue;
      const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
      for (const name of scanner.getAllMethodNames(controller.prototype as object)) {
        const handler = (controller.prototype as Record<string, unknown>)[name] as () => void;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        const verb = method === undefined ? undefined : METHOD_NAMES[method];
        if (path === undefined || !verb) continue;
        const full = `/v1/${base}/${path}`.replace(/\/+/g, '/').replace(/\/$/, '');
        // Public store pages are open to everyone by design; the route-access test lists them.
        if (full.includes(':storeId') && !full.startsWith('/v1/public/')) {
          routes.push({ method: verb, path: full });
        }
      }
    }
    return routes;
  }

  it('finds the store routes it protects', () => {
    expect(storeRoutes().length).toBeGreaterThanOrEqual(7);
  });

  it("answers 404 on every store route when a member of one store tries another's", async () => {
    const failures: string[] = [];
    for (const route of storeRoutes()) {
      const path = route.path.replace(':storeId', bobStore).replace(/:\w+/g, SOME_UUID);
      const response = await request(app.getHttpServer())
        [route.method](path)
        .set('origin', ORIGIN)
        .set('Cookie', alice.cookies)
        .send({});
      if (response.status !== 404)
        failures.push(`${route.method.toUpperCase()} ${path}: ${String(response.status)}`);
    }
    expect(failures).toEqual([]);
  });

  it('answers 401 on every store route without a session', async () => {
    for (const route of storeRoutes()) {
      const path = route.path.replace(':storeId', aliceStore).replace(/:\w+/g, SOME_UUID);
      const response = await request(app.getHttpServer())[route.method](path).set('origin', ORIGIN);
      expect(response.status, `${route.method} ${path}`).toBe(401);
    }
  });

  it('answers 404, not an error, for a malformed store ID', async () => {
    await request(app.getHttpServer())
      .get("/v1/stores/1' OR '1'='1")
      .set('Cookie', alice.cookies)
      .expect(404);
  });

  describe('row-level security in PostgreSQL, as the application role', () => {
    let appDb: pg.Client;

    beforeAll(async () => {
      appDb = new pg.Client({ connectionString: inject('appDatabaseUrl') });
      await appDb.connect();
    });

    afterAll(async () => {
      await appDb.end();
    });

    async function scoped<T>(settings: Record<string, string>, work: () => Promise<T>) {
      await appDb.query('BEGIN');
      try {
        for (const [key, value] of Object.entries(settings)) {
          await appDb.query('SELECT set_config($1, $2, true)', [key, value]);
        }
        return await work();
      } finally {
        await appDb.query('ROLLBACK');
      }
    }

    it('shows no store rows at all when no user or store is set', async () => {
      const { rows } = await appDb.query('SELECT id FROM stores');
      expect(rows).toEqual([]);
      const members = await appDb.query('SELECT id FROM store_memberships');
      expect(members.rows).toEqual([]);
    });

    it("hides another store's rows even if a query asks for them by ID", async () => {
      const rows = await scoped(
        { 'app.user_id': alice.id, 'app.store_id': aliceStore },
        async () => {
          const stores = await appDb.query<{ id: string }>('SELECT id FROM stores WHERE id = $1', [
            bobStore,
          ]);
          const members = await appDb.query<{ id: string }>(
            'SELECT id FROM store_memberships WHERE store_id = $1',
            [bobStore],
          );
          return [...stores.rows, ...members.rows];
        },
      );
      expect(rows).toEqual([]);
    });

    it("refuses to write into another store's tables", async () => {
      await expect(
        scoped({ 'app.user_id': alice.id, 'app.store_id': aliceStore }, () =>
          appDb.query(
            `INSERT INTO store_memberships (store_id, user_id, role) VALUES ($1, $2, 'OWNER')`,
            [bobStore, alice.id],
          ),
        ),
      ).rejects.toThrow(/row-level security/);

      const changed = await scoped({ 'app.user_id': alice.id, 'app.store_id': aliceStore }, () =>
        appDb.query(`UPDATE stores SET name = 'Taken' WHERE id = $1`, [bobStore]),
      );
      expect(changed.rowCount).toBe(0);
    });

    it('lets a user see only their own memberships across stores', async () => {
      const rows = await scoped(
        { 'app.user_id': alice.id },
        async () =>
          (await appDb.query<{ store_id: string }>('SELECT store_id FROM store_memberships')).rows,
      );
      expect(rows.map((row) => row.store_id)).toEqual([aliceStore]);
    });

    it('cannot create a store on behalf of someone else', async () => {
      await expect(
        scoped({ 'app.user_id': alice.id }, () =>
          appDb.query(
            `INSERT INTO stores (name, store_type, created_by) VALUES ('X', 'HANDMADE_ART', $1)`,
            [bob.id],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('settings end with the transaction, so a pooled connection cannot leak them', async () => {
      await scoped({ 'app.user_id': alice.id, 'app.store_id': aliceStore }, async () => {
        const { rows } = await appDb.query('SELECT id FROM stores');
        expect(rows.length).toBe(1);
      });
      const after = await appDb.query('SELECT id FROM stores');
      expect(after.rows).toEqual([]);
    });

    it('measures the cost of scoping every request in a transaction', async () => {
      const runs = 200;
      const time = async (work: () => Promise<unknown>) => {
        const started = performance.now();
        for (let index = 0; index < runs; index += 1) await work();
        return (performance.now() - started) / runs;
      };
      const plain = await time(() => appDb.query('SELECT 1'));
      const scopedQuery = await time(() =>
        scoped({ 'app.user_id': alice.id, 'app.store_id': aliceStore }, () =>
          appDb.query('SELECT id FROM stores'),
        ),
      );
      // Reported in docs/adr/0004. A few extra round trips per request.
      // eslint-disable-next-line no-console -- the measurement is the point of this test
      console.info(
        `RLS cost per request: plain ${plain.toFixed(2)} ms, scoped ${scopedQuery.toFixed(2)} ms`,
      );
      expect(scopedQuery).toBeLessThan(25);
    });
  });
});

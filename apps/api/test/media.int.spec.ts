import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type {
  DisputeSummary,
  ImportReport,
  MediaItem,
  MediaUploadTicket,
  Product,
  ProductPage,
} from '@zewarhub/contracts';
import type pg from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EICAR_TEST_STRING } from '../src/platform/scanning/eicar.js';
import { MOCK_AI_MARKER } from '../src/modules/media/detector.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp } from './helpers.js';
import { reviewKit } from './review-kit.js';
import { ORIGIN, ownerDb, type TestUser } from './users.js';

/** ffmpeg is installed in CI and in the API image; locally the video tests run only if it is. */
function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const ffmpeg = hasFfmpeg();
if (!ffmpeg && process.env['CI'] === 'true') throw new Error('ffmpeg is required in CI');

const photo = (width = 1200, height = 900) =>
  sharp({ create: { width, height, channels: 3, background: { r: 190, g: 150, b: 70 } } });

const AI_XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
 Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/>
</rdf:RDF></x:xmpmeta>`;

function testVideo(seconds: number, comment: string): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'zewar-test-video-'));
  try {
    const out = join(dir, 'clip.mp4');
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc=duration=${String(seconds)}:size=320x240:rate=10`,
      '-f',
      'lavfi',
      '-i',
      `sine=duration=${String(seconds)}`,
      '-metadata',
      `comment=${comment}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-shortest',
      out,
    ]);
    return readFileSync(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('product media and CSV import', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let db: pg.Client;
  const kit = reviewKit(
    () => app,
    () => db,
  );
  const { as } = kit;
  const del = (user: TestUser, path: string) =>
    request(app.getHttpServer()).delete(path).set('origin', ORIGIN).set('Cookie', user.cookies);
  const put = (user: TestUser, path: string, body: object) =>
    request(app.getHttpServer())
      .put(path)
      .set('origin', ORIGIN)
      .set('Cookie', user.cookies)
      .send(body);
  const csv = (user: TestUser, storeId: string, text: string, fileName = 'stock.csv') =>
    request(app.getHttpServer())
      .post(`/v1/stores/${storeId}/imports?fileName=${encodeURIComponent(fileName)}`)
      .set('origin', ORIGIN)
      .set('Cookie', user.cookies)
      .set('Content-Type', 'text/csv')
      .send(text);

  let categoryId: string;

  async function approvedStore(label: string, storeTypes = ['FINE_JEWELLERY']) {
    const ready = await kit.readyStore(label);
    let version = ready.application.version;
    if (storeTypes.join() !== 'FINE_JEWELLERY') {
      const saved = await as(ready.owner)
        .patch(`/v1/stores/${ready.storeId}/application`, { version, storeTypes })
        .expect(200);
      version = (saved.body as { version: number }).version;
    }
    await kit.submit(ready.owner, ready.storeId, version);
    const admin = await kit.staff(`${label}-admin`, 'ADMIN');
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    return { ...ready, admin };
  }

  async function newProduct(owner: TestUser, storeId: string, titleEn = 'Polki ring') {
    return (
      await as(owner)
        .post(`/v1/stores/${storeId}/products`, { productType: 'FINE_JEWELLERY', titleEn })
        .expect(201)
    ).body as Product;
  }

  async function settle(owner: TestUser, path: string): Promise<MediaItem> {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const item = (await as(owner).get(path).expect(200)).body as MediaItem;
      if (item.status !== 'PROCESSING' || Date.now() > deadline) return item;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  async function upload(
    owner: TestUser,
    storeId: string,
    productId: string,
    bytes: Uint8Array,
    contentType: string,
    aiDisclosure = 'NOT_AI',
    fileName = 'photo.jpg',
  ): Promise<MediaItem> {
    const base = `/v1/stores/${storeId}/products/${productId}/media`;
    const ticket = (
      await as(owner)
        .post(`${base}/uploads`, { fileName, contentType, sizeBytes: bytes.length, aiDisclosure })
        .expect(201)
    ).body as MediaUploadTicket;
    const form = new FormData();
    for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
    form.append('file', new Blob([Buffer.from(bytes)], { type: contentType }));
    expect((await fetch(ticket.url, { method: 'POST', body: form })).status).toBeLessThan(300);
    await as(owner).post(`${base}/${ticket.mediaId}/complete`).expect(202);
    return settle(owner, `${base}/${ticket.mediaId}`);
  }

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off', AI_MEDIA_DETECTOR: 'mock' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM categories WHERE slug = 'rings'`,
    );
    categoryId = rows[0]?.id ?? '';
  });

  afterAll(async () => {
    await db.end();
    await worker.close();
    await app.close();
  });

  describe('photos', () => {
    it('are re-encoded into WebP sizes with no metadata, and shown through short-lived links', async () => {
      const { owner, storeId } = await kit.readyStore('media-photo');
      const product = await newProduct(owner, storeId);
      const original = await photo(2400, 1800)
        .withExif({ IFD0: { Artist: 'Seller', Make: 'Phone' } })
        .jpeg()
        .toBuffer();
      const item = await upload(owner, storeId, product.id, original, 'image/jpeg');
      expect(item).toMatchObject({
        kind: 'IMAGE',
        status: 'READY',
        width: 2400,
        height: 1800,
        aiDisclosure: 'NOT_AI',
        // The test detector scores every photo; a low score suggests nothing.
        signals: [{ kind: 'DETECTOR', suggests: null, detail: 'Detector score 0.03', score: 0.03 }],
        mismatch: false,
        dispute: null,
      });
      for (const [name, width] of [
        ['thumb', 400],
        ['medium', 1000],
        ['large', 2000],
      ] as const) {
        const url = item.urls[name];
        expect(url).toBeTruthy();
        const response = await fetch(url ?? '');
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe('image/webp');
        const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
        expect(meta.width).toBe(width);
        expect(meta.exif).toBeUndefined();
      }
      // The original never leaves quarantine, and quarantine is emptied.
      const { rows } = await db.query<{ count: string }>(
        `SELECT count(*) FROM image_fingerprints WHERE file_id = $1 AND kind = 'PRODUCT'`,
        [item.id],
      );
      expect(rows[0]?.count).toBe('1');

      const list = (await as(owner).get(`/v1/stores/${storeId}/products`).expect(200))
        .body as ProductPage;
      expect(list.items.find((p) => p.id === product.id)?.coverUrl).toBeTruthy();
    });

    it('need an AI disclosure on every upload, with no default', async () => {
      const { owner, storeId } = await kit.readyStore('media-disclosure');
      const product = await newProduct(owner, storeId);
      const refused = await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/media/uploads`, {
          fileName: 'a.jpg',
          contentType: 'image/jpeg',
          sizeBytes: 1000,
        })
        .expect(400);
      expect(refused.body).toMatchObject({ code: 'VALIDATION_FAILED' });
      await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/media/uploads`, {
          fileName: 'a.svg',
          contentType: 'image/svg+xml',
          sizeBytes: 1000,
          aiDisclosure: 'NOT_AI',
        })
        .expect(400);
    });

    it('are refused when infected, mislabelled, too small or not pictures', async () => {
      const { owner, storeId } = await kit.readyStore('media-refuse');
      const product = await newProduct(owner, storeId);
      const jpeg = await photo().jpeg().toBuffer();
      const cases: [Uint8Array, string, string][] = [
        [Buffer.from(EICAR_TEST_STRING), 'image/jpeg', 'MALWARE'],
        [jpeg, 'image/png', 'TYPE_MISMATCH'],
        [jpeg, 'video/mp4', 'TYPE_MISMATCH'],
        [await photo(200, 200).png().toBuffer(), 'image/png', 'TOO_SMALL'],
        [
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
          'image/png',
          'UNSUPPORTED_TYPE',
        ],
      ];
      for (const [bytes, type, reason] of cases) {
        const item = await upload(owner, storeId, product.id, bytes, type);
        expect([item.status, item.rejectReason]).toEqual(['REJECTED', reason]);
      }
      const { rows } = await db.query<{ action: string }>(
        `SELECT action FROM audit_logs WHERE metadata->>'storeId' = $1 AND action LIKE 'media.%'`,
        [storeId],
      );
      expect(rows.map((r) => r.action)).toContain('media.malware_detected');
    });

    it('keep their order, can be reordered, and a live product keeps at least one photo', async () => {
      const { owner, storeId } = await approvedStore('media-order');
      const product = await newProduct(owner, storeId);
      const base = `/v1/stores/${storeId}/products/${product.id}/media`;
      const first = await upload(
        owner,
        storeId,
        product.id,
        await photo().jpeg().toBuffer(),
        'image/jpeg',
      );
      const second = await upload(
        owner,
        storeId,
        product.id,
        await photo().png().toBuffer(),
        'image/png',
        'NOT_AI',
        'b.png',
      );
      expect([first.position, second.position]).toEqual([0, 1]);

      const reordered = (
        await put(owner, `${base}/order`, { order: [second.id, first.id] }).expect(200)
      ).body as MediaItem[];
      expect(reordered.map((m) => m.id)).toEqual([second.id, first.id]);
      await put(owner, `${base}/order`, { order: [second.id] }).expect(409);

      const saved = (
        await as(owner)
          .patch(`/v1/stores/${storeId}/products/${product.id}`, {
            version: product.version,
            descriptionEn: 'Hand-finished 22K gold ring with a polki centre, made in Lahore.',
            categoryId,
            jewellery: { metal: 'GOLD', fineness: 916, hallmark: null },
            variants: [
              {
                id: product.variants[0]?.id,
                label: null,
                sku: 'MED-1',
                priceMinor: 100_000,
                size: null,
                grossWeightMg: null,
                netWeightMg: 4000,
              },
            ],
          })
          .expect(200)
      ).body as Product;
      expect(saved.media.map((m) => m.id)).toEqual([second.id, first.id]);
      expect(saved.checks.every((c) => c.ok)).toBe(true);
      await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/publish`, { version: saved.version })
        .expect(200);

      await del(owner, `${base}/${second.id}`).expect(204);
      const last = await del(owner, `${base}/${first.id}`).expect(422);
      expect(last.body).toMatchObject({ code: 'PUBLISH_BLOCKED', errors: [{ path: 'IMAGES' }] });
      const remaining = (await as(owner).get(base).expect(200)).body as MediaItem[];
      expect(remaining.map((m) => m.id)).toEqual([first.id]);

      // Another store cannot see or change them.
      const other = await kit.readyStore('media-other');
      await as(other.owner).get(`/v1/stores/${storeId}/products/${product.id}/media`).expect(404);
      await as(other.owner)
        .get(`/v1/stores/${other.storeId}/products/${product.id}/media`)
        .expect(404);
    });
  });

  describe('AI signals and disputes', () => {
    it('warn the seller and open a dispute that staff decide, without blocking anything', async () => {
      const { owner, storeId, admin } = await approvedStore('media-ai');
      const product = await newProduct(owner, storeId);
      const generated = await photo().withXmp(AI_XMP).jpeg().toBuffer();
      const item = await upload(owner, storeId, product.id, generated, 'image/jpeg', 'NOT_AI');
      expect(item.status).toBe('READY');
      expect(item.signals).toContainEqual(
        expect.objectContaining({ kind: 'IPTC_AI_SOURCE', suggests: 'AI_GENERATED' }),
      );
      expect(item).toMatchObject({
        suggested: 'AI_GENERATED',
        mismatch: true,
        dispute: { status: 'OPEN', declared: 'NOT_AI', suggested: 'AI_GENERATED' },
      });
      // The seller can still use it: the publish checks do not look at signals.
      const product2 = (
        await as(owner).get(`/v1/stores/${storeId}/products/${product.id}`).expect(200)
      ).body as Product;
      expect(product2.checks.find((c) => c.key === 'IMAGES')?.ok).toBe(true);

      // Staff routes do not exist for anyone else.
      await as(owner).get('/v1/admin/disputes').expect(404);
      const open = (await as(admin).get('/v1/admin/disputes').expect(200)).body as DisputeSummary[];
      const mine = open.find((d) => d.mediaId === item.id);
      expect(mine).toMatchObject({ storeId, productId: product.id, currentDisclosure: 'NOT_AI' });
      expect(mine?.previewUrl).toBeTruthy();

      await as(admin)
        .post(`/v1/admin/disputes/${mine?.id ?? ''}/resolve`, {
          outcome: 'UPHELD',
          note: 'Too short',
        })
        .expect(400);
      const decided = (
        await as(admin)
          .post(`/v1/admin/disputes/${mine?.id ?? ''}/resolve`, {
            outcome: 'UPHELD',
            corrected: 'AI_GENERATED',
            note: 'IPTC metadata names a generative model.',
          })
          .expect(200)
      ).body as DisputeSummary;
      expect(decided).toMatchObject({
        status: 'UPHELD',
        corrected: 'AI_GENERATED',
        currentDisclosure: 'AI_GENERATED',
      });
      await as(admin)
        .post(`/v1/admin/disputes/${mine?.id ?? ''}/resolve`, {
          outcome: 'DISMISSED',
          note: 'Changed my mind about this.',
        })
        .expect(409);
      // Even code that skipped the service could not reopen a decision.
      await expect(
        db.query(
          `UPDATE ai_disclosure_disputes SET status = 'OPEN', resolved_at = NULL, corrected = NULL WHERE id = $1`,
          [mine?.id],
        ),
      ).rejects.toThrow(/decided dispute cannot change/);

      const after = (
        await as(owner)
          .get(`/v1/stores/${storeId}/products/${product.id}/media/${item.id}`)
          .expect(200)
      ).body as MediaItem;
      expect(after).toMatchObject({
        aiDisclosure: 'AI_GENERATED',
        mismatch: false,
        dispute: { status: 'UPHELD' },
      });
      // A corrected answer cannot be lowered again.
      const base = `/v1/stores/${storeId}/products/${product.id}/media/${item.id}`;
      await as(owner).patch(base, { aiDisclosure: 'NOT_AI' }).expect(409);
      await as(owner).patch(base, { altEn: 'Ruby ring on velvet' }).expect(200);
    });

    it('open a dispute when the answer is changed to contradict the signals later', async () => {
      const { owner, storeId } = await kit.readyStore('media-ai-later');
      const product = await newProduct(owner, storeId);
      const generated = await photo().withXmp(AI_XMP).jpeg().toBuffer();
      const item = await upload(
        owner,
        storeId,
        product.id,
        generated,
        'image/jpeg',
        'AI_GENERATED',
      );
      expect(item).toMatchObject({ mismatch: false, dispute: null });
      const changed = (
        await as(owner)
          .patch(`/v1/stores/${storeId}/products/${product.id}/media/${item.id}`, {
            aiDisclosure: 'NOT_AI',
          })
          .expect(200)
      ).body as MediaItem;
      expect(changed).toMatchObject({
        mismatch: true,
        dispute: { status: 'OPEN', declared: 'NOT_AI', suggested: 'AI_GENERATED' },
      });
    });

    it('do not count abandoned uploads toward the limit', async () => {
      const { owner, storeId } = await kit.readyStore('media-abandoned');
      const product = await newProduct(owner, storeId);
      await db.query(
        `INSERT INTO media_assets (id, store_id, product_id, uploaded_by, kind, file_name,
           declared_type, size_bytes, position, ai_disclosure, created_at)
         SELECT gen_random_uuid(), $1, $2, gen_random_uuid(), 'IMAGE', 'old.jpg', 'image/jpeg',
           100, n, 'NOT_AI', now() - interval '1 hour'
         FROM generate_series(0, 11) AS n`,
        [storeId, product.id],
      );
      await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/media/uploads`, {
          fileName: 'new.jpg',
          contentType: 'image/jpeg',
          sizeBytes: 1000,
          aiDisclosure: 'NOT_AI',
        })
        .expect(201);
    });

    it('record a configured detector score, and say nothing when the seller already disclosed', async () => {
      const { owner, storeId } = await kit.readyStore('media-detector');
      const product = await newProduct(owner, storeId);
      const marked = Buffer.concat([await photo().jpeg().toBuffer(), Buffer.from(MOCK_AI_MARKER)]);
      const item = await upload(owner, storeId, product.id, marked, 'image/jpeg', 'AI_GENERATED');
      expect(item.signals).toEqual([
        expect.objectContaining({ kind: 'DETECTOR', suggests: 'AI_GENERATED', score: 0.97 }),
      ]);
      expect(item).toMatchObject({ mismatch: false, dispute: null });
      // Bytes hidden after the picture do not survive re-encoding.
      const large = await fetch(item.urls.large ?? '');
      expect(Buffer.from(await large.arrayBuffer()).includes(MOCK_AI_MARKER)).toBe(false);
    });
  });

  describe.skipIf(!ffmpeg)('videos', () => {
    it('are converted to MP4 with a poster, and their tags read for AI signals', async () => {
      const { owner, storeId } = await kit.readyStore('media-video');
      const product = await newProduct(owner, storeId);
      const clip = testVideo(2, 'Made with Stable Diffusion');
      const item = await upload(
        owner,
        storeId,
        product.id,
        clip,
        'video/mp4',
        'NOT_AI',
        'clip.mp4',
      );
      expect(item).toMatchObject({ kind: 'VIDEO', status: 'READY', width: 320, height: 240 });
      expect(item.durationMs).toBeGreaterThan(1500);
      expect(item.signals.map((s) => s.detail)).toEqual(['Stable Diffusion']);
      expect(item.dispute?.status).toBe('OPEN');
      const video = await fetch(item.urls.video ?? '');
      expect(video.headers.get('content-type')).toBe('video/mp4');
      const poster = await fetch(item.urls.poster ?? '');
      expect(poster.headers.get('content-type')).toBe('image/webp');

      // A video is not a photo: the product still needs one.
      const view = (await as(owner).get(`/v1/stores/${storeId}/products/${product.id}`).expect(200))
        .body as Product;
      expect(view.checks.find((c) => c.key === 'IMAGES')?.ok).toBe(false);
    });

    it('are refused when longer than a minute', async () => {
      const { owner, storeId } = await kit.readyStore('media-long');
      const product = await newProduct(owner, storeId);
      const item = await upload(
        owner,
        storeId,
        product.id,
        testVideo(62, 'plain'),
        'video/mp4',
        'NOT_AI',
        'long.mp4',
      );
      expect([item.status, item.rejectReason]).toEqual(['REJECTED', 'TOO_LONG']);
    });
  });

  describe('CSV import', () => {
    const HEADER =
      'product_ref,type,title_en,title_ur,category,sku,price,stock,low_stock_level,metal,purity,net_weight_g';

    it('reports every row first, saves only on confirmation, and is safe to repeat', async () => {
      const { owner, storeId } = await kit.readyStore('import');
      const file = [
        HEADER,
        'ring,fine,Polki ring,پولکی انگوٹھی,rings,R-7,"41,200",3,1,gold,22k,4.2',
        'ring,,,,,R-8,42000,0,,,,4.3',
        'bad,fine,Broken,,rings,B-1,abc,1,,gold,22k,1',
        ',jewels,Unknown type,,,U-1,10,,,,,',
        ',fine,=HYPERLINK("http://x"),,,F-1,10,,,,,',
      ].join('\r\n');
      const checked = (await csv(owner, storeId, file).expect(201)).body as ImportReport;
      expect(checked).toMatchObject({
        status: 'VALIDATED',
        totalRows: 5,
        productsToCreate: 2,
        counts: { VALID: 3, INVALID: 2, EXISTING: 0, CREATED: 0, SKIPPED: 0 },
      });
      expect(checked.rows.find((r) => r.rowNumber === 4)?.errors).toEqual([
        { column: 'price', code: 'INVALID' },
      ]);
      // Nothing is saved before confirming.
      const before = (await as(owner).get(`/v1/stores/${storeId}/products`).expect(200))
        .body as ProductPage;
      expect(before.items).toHaveLength(0);

      const errors = await as(owner)
        .get(`/v1/stores/${storeId}/imports/${checked.id}/errors.csv`)
        .expect(200);
      expect(errors.headers['content-type']).toMatch(/text\/csv/);
      expect(errors.text.split('\r\n')[0]).toMatch(/^row,errors,product_ref,type/);
      expect(errors.text).toContain('price: Not a valid value');
      expect(errors.text).toContain('type: Use fine, artificial or handmade');

      const saved = (
        await as(owner).post(`/v1/stores/${storeId}/imports/${checked.id}/commit`).expect(200)
      ).body as ImportReport;
      expect(saved).toMatchObject({
        status: 'COMMITTED',
        createdProducts: 2,
        counts: { CREATED: 3 },
      });
      const again = (
        await as(owner).post(`/v1/stores/${storeId}/imports/${checked.id}/commit`).expect(200)
      ).body as ImportReport;
      expect(again.createdProducts).toBe(2);

      const list = (await as(owner).get(`/v1/stores/${storeId}/products`).expect(200))
        .body as ProductPage;
      expect(list.items).toHaveLength(2);
      const ringId = saved.rows.find((r) => r.sku === 'R-7')?.productId ?? '';
      const ring = (await as(owner).get(`/v1/stores/${storeId}/products/${ringId}`).expect(200))
        .body as Product;
      expect(ring).toMatchObject({
        status: 'DRAFT',
        titleUr: 'پولکی انگوٹھی',
        categoryId,
        jewellery: { metal: 'GOLD', fineness: 916 },
      });
      expect(
        ring.variants.map((v) => [
          v.sku,
          v.priceMinor,
          v.netWeightMg,
          v.stock.onHand,
          v.stock.lowThreshold,
        ]),
      ).toEqual([
        ['R-7', 4_120_000, 4200, 3, 1],
        ['R-8', 4_200_000, 4300, 0, null],
      ]);
      const ledger = await db.query<{ delta: number; reason: string }>(
        `SELECT delta, reason FROM inventory_movements WHERE store_id = $1`,
        [storeId],
      );
      expect(ledger.rows).toEqual([{ delta: 3, reason: 'RECEIVED' }]);
      // A formula is kept as the seller's text, never run.
      const formula = list.items.find((p) => p.titleEn.startsWith('=HYPERLINK'));
      expect(formula).toBeTruthy();

      // Importing the same file again creates nothing: those SKUs are already in the catalog.
      const repeat = (await csv(owner, storeId, file).expect(201)).body as ImportReport;
      expect(repeat.counts).toMatchObject({ VALID: 0, EXISTING: 3 });
    });

    it('refuses files it cannot read, and anything over 1 MB', async () => {
      const { owner, storeId } = await kit.readyStore('import-refuse');
      const missing = await csv(owner, storeId, 'sku\nA-1').expect(400);
      expect(missing.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'MISSING_COLUMNS' }],
      });
      await csv(owner, storeId, `${HEADER}\n"unclosed`).expect(400);
      await csv(owner, storeId, `${HEADER}\n${',fine,Ring,,,S-1,10,,,,,\n'.repeat(70_000)}`).expect(
        413,
      );
      // Nobody outside the store can import into it.
      const other = await kit.readyStore('import-other');
      await csv(other.owner, storeId, `${HEADER}\n,fine,Ring,,,S-1,10,,,,,`).expect(404);
    });
  });
});

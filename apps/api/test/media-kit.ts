import { randomUUID } from 'node:crypto';
import type pg from 'pg';

/**
 * A processed photo, written straight to the database. For tests about catalog rules; the real
 * upload, scanning and processing are tested in media.int.spec.ts.
 */
export async function readyPhoto(
  db: pg.Client,
  storeId: string,
  productId: string,
  aiDisclosure: 'NOT_AI' | 'AI_EDITED' | 'AI_GENERATED' = 'NOT_AI',
): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO media_assets
       (id, store_id, product_id, uploaded_by, kind, status, file_name, declared_type,
        detected_type, size_bytes, position, ai_disclosure, width, height, processed_at)
     VALUES ($1, $2, $3, $4, 'IMAGE', 'READY', 'photo.jpg', 'image/jpeg', 'image/jpeg', 1000,
       (SELECT COALESCE(MAX(position) + 1, 0) FROM media_assets WHERE product_id = $3),
       $5, 1200, 900, now())`,
    [id, storeId, productId, randomUUID(), aiDisclosure],
  );
  return id;
}

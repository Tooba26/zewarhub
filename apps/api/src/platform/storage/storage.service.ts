import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';

export type Bucket = 'private' | 'quarantine' | 'public';

const VIEW_WINDOW_MS = 30 * 60 * 1000;

/**
 * S3-compatible storage, so any provider works. Two clients share credentials: one talks to the
 * storage server from inside the network, and one signs links with the address browsers use.
 */
@Injectable()
export class StorageService implements OnModuleDestroy {
  private readonly internal: S3Client;
  private readonly signer: S3Client;
  private readonly buckets: Record<Bucket, string>;

  constructor(@InjectEnv() env: Env) {
    const shared = {
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    };
    this.internal = new S3Client({ ...shared, endpoint: env.S3_ENDPOINT });
    this.signer = new S3Client({ ...shared, endpoint: env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT });
    this.buckets = {
      private: env.S3_BUCKET_PRIVATE,
      quarantine: env.S3_BUCKET_QUARANTINE,
      public: env.S3_BUCKET_PUBLIC,
    };
  }

  /**
   * A browser upload straight to quarantine. Storage itself enforces the exact key, the declared
   * type and the size range, so the upload cannot be redirected or enlarged.
   */
  async presignUpload(key: string, contentType: string, maxBytes: number, seconds: number) {
    return createPresignedPost(this.signer, {
      Bucket: this.buckets.quarantine,
      Key: key,
      Conditions: [
        ['content-length-range', 1, maxBytes],
        ['eq', '$Content-Type', contentType],
      ],
      Fields: { 'Content-Type': contentType },
      Expires: seconds,
    });
  }

  async size(bucket: Bucket, key: string): Promise<number | null> {
    try {
      const head = await this.internal.send(
        new HeadObjectCommand({ Bucket: this.buckets[bucket], Key: key }),
      );
      return head.ContentLength ?? 0;
    } catch (error) {
      if (
        (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404
      ) {
        return null;
      }
      throw error;
    }
  }

  /** Reads at most `limit` bytes. A larger object is reported as too large, never read in full. */
  async read(bucket: Bucket, key: string, limit: number): Promise<Uint8Array | 'TOO_LARGE'> {
    const object = await this.internal.send(
      new GetObjectCommand({ Bucket: this.buckets[bucket], Key: key }),
    );
    if ((object.ContentLength ?? 0) > limit) return 'TOO_LARGE';
    const bytes = await object.Body?.transformToByteArray();
    if (!bytes) return new Uint8Array();
    return bytes.length > limit ? 'TOO_LARGE' : bytes;
  }

  async write(bucket: Bucket, key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.internal.send(
      new PutObjectCommand({
        Bucket: this.buckets[bucket],
        Key: key,
        Body: bytes,
        ContentType: contentType,
      }),
    );
  }

  /**
   * Streams a file of unknown length into storage in 5 MB parts, one at a time, so an export of
   * any size holds about one part in memory.
   */
  async upload(bucket: Bucket, key: string, body: Readable, contentType: string): Promise<void> {
    await new Upload({
      client: this.internal,
      params: { Bucket: this.buckets[bucket], Key: key, Body: body, ContentType: contentType },
      queueSize: 1,
      partSize: 5 * 1024 * 1024,
      leavePartsOnError: false,
    }).done();
  }

  async remove(bucket: Bucket, key: string): Promise<void> {
    await this.internal.send(new DeleteObjectCommand({ Bucket: this.buckets[bucket], Key: key }));
  }

  /** A short-lived link that always downloads, so a document can never run in the browser. */
  async presignDownload(
    bucket: Bucket,
    key: string,
    fileName: string,
    contentType: string,
    seconds: number,
  ): Promise<string> {
    const encoded = encodeURIComponent(fileName).replace(
      /['()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.buckets[bucket],
        Key: key,
        ResponseContentDisposition: `attachment; filename="document"; filename*=UTF-8''${encoded}`,
        ResponseContentType: contentType,
      }),
      { expiresIn: seconds },
    );
  }

  /**
   * A short-lived link for showing processed media in the browser. Only files ZewarHub re-encoded
   * itself are served this way; uploads and documents always download.
   */
  async presignView(
    bucket: Bucket,
    key: string,
    contentType: string,
    seconds: number,
  ): Promise<string> {
    return getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.buckets[bucket],
        Key: key,
        ResponseContentType: contentType,
        ResponseContentDisposition: 'inline',
        ResponseCacheControl: `private, max-age=${String(seconds)}`,
      }),
      // Signed at the start of a window, so the same link repeats and browsers can cache it.
      {
        signingDate: new Date(Math.floor(Date.now() / VIEW_WINDOW_MS) * VIEW_WINDOW_MS),
        expiresIn: seconds + VIEW_WINDOW_MS / 1000,
      },
    );
  }

  onModuleDestroy(): void {
    this.internal.destroy();
    this.signer.destroy();
  }
}

import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ClamdScanner, EicarOnlyScanner, ScannerUnavailableError } from './scanner.js';
import { EICAR_TEST_STRING } from './eicar.js';
import { sniffDocumentType } from './sniff.js';

const EICAR = EICAR_TEST_STRING;
const bytes = (...values: number[]) => new Uint8Array(values);

describe('real file type', () => {
  it('recognises each accepted type from its first bytes', () => {
    expect(sniffDocumentType(new TextEncoder().encode('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniffDocumentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(
      'image/png',
    );
    expect(sniffDocumentType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffDocumentType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });

  it('refuses anything else, whatever it is called', () => {
    expect(sniffDocumentType(new TextEncoder().encode('<html><script>'))).toBeNull();
    expect(sniffDocumentType(bytes(0x4d, 0x5a))).toBeNull(); // a Windows program
    expect(sniffDocumentType(new Uint8Array())).toBeNull();
  });
});

describe('development scanner', () => {
  it('finds the EICAR test file and passes ordinary content', async () => {
    const scanner = new EicarOnlyScanner();
    expect(await scanner.scan(new TextEncoder().encode(EICAR))).toEqual({
      clean: false,
      signature: 'Eicar-Test-Signature',
    });
    expect(await scanner.scan(new TextEncoder().encode('%PDF-1.7 hello'))).toEqual({ clean: true });
  });
});

describe('clamd protocol', () => {
  let server: Server | undefined;

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      if (server) {
        server.close(() => {
          resolve();
        });
      } else {
        resolve();
      }
    });
    server = undefined;
  });

  /** A fake clamd that reads the stream and answers with the given reply. */
  async function fakeClamd(reply: (received: Buffer) => string): Promise<number> {
    server = createServer((socket) => {
      let received = Buffer.alloc(0);
      socket.on('data', (data: Buffer) => {
        received = Buffer.concat([received, data]);
        // Walk the chunks after the 10-byte command; a zero length marks the end of the stream.
        let offset = 10;
        while (received.length >= offset + 4) {
          const length = received.readUInt32BE(offset);
          if (length === 0) {
            socket.end(`${reply(received)}\0`);
            return;
          }
          offset += 4 + length;
        }
      });
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    return typeof address === 'object' && address ? address.port : 0;
  }

  it('streams the file in length-prefixed chunks and reads a clean verdict', async () => {
    let received: Buffer = Buffer.alloc(0);
    const port = await fakeClamd((data) => {
      received = data;
      return 'stream: OK';
    });
    const result = await new ClamdScanner('127.0.0.1', port).scan(
      new TextEncoder().encode('hello'),
    );
    expect(result).toEqual({ clean: true });
    expect(received.subarray(0, 10).toString()).toBe('zINSTREAM\0');
    expect(received.readUInt32BE(10)).toBe(5);
    expect(received.subarray(14, 19).toString()).toBe('hello');
    expect(received.readUInt32BE(19)).toBe(0);
  });

  it('reports the signature of an infected file', async () => {
    const port = await fakeClamd(() => 'stream: Win.Test.EICAR_HDB-1 FOUND');
    expect(await new ClamdScanner('127.0.0.1', port).scan(new Uint8Array([1]))).toEqual({
      clean: false,
      signature: 'Win.Test.EICAR_HDB-1',
    });
  });

  it('gives no verdict, rather than a pass, on errors or an unreachable daemon', async () => {
    const port = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR');
    await expect(new ClamdScanner('127.0.0.1', port).scan(new Uint8Array([1]))).rejects.toThrow(
      ScannerUnavailableError,
    );
    await expect(new ClamdScanner('127.0.0.1', 1).scan(new Uint8Array([1]))).rejects.toThrow(
      ScannerUnavailableError,
    );
  });
});

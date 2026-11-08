import { Socket } from 'node:net';
import { EICAR_TEST_STRING } from './eicar.js';

export type ScanResult = { clean: true } | { clean: false; signature: string };

/** Thrown when no verdict could be reached. Files then stay pending: they never pass by default. */
export class ScannerUnavailableError extends Error {
  constructor(cause: unknown) {
    super('Malware scanner unavailable', { cause });
    this.name = 'ScannerUnavailableError';
  }
}

export interface MalwareScanner {
  scan(bytes: Uint8Array): Promise<ScanResult>;
}

const CHUNK = 64 * 1024;
const TIMEOUT_MS = 60_000;

/**
 * Talks to ClamAV's daemon over its INSTREAM protocol, so files are streamed to it and never need
 * a shared disk. This avoids the unmaintained Node wrappers around ClamAV.
 */
export class ClamdScanner implements MalwareScanner {
  constructor(
    private readonly host: string,
    private readonly port: number,
  ) {}

  scan(bytes: Uint8Array): Promise<ScanResult> {
    return new Promise((resolve, reject) => {
      const socket = new Socket();
      let reply = '';
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new ScannerUnavailableError(error));
      };

      socket.setTimeout(TIMEOUT_MS, () => {
        fail(new Error('clamd timed out'));
      });
      socket.on('error', fail);
      const finish = () => {
        if (settled) return;
        settled = true;
        socket.destroy();
        const verdict = reply.replace(/\0/g, '').trim();
        if (/: OK$/.test(verdict)) {
          resolve({ clean: true });
          return;
        }
        const found = /: (.+) FOUND$/.exec(verdict);
        if (found?.[1]) {
          resolve({ clean: false, signature: found[1] });
          return;
        }
        // Size limits, errors and anything unexpected: no verdict, so no pass.
        reject(new ScannerUnavailableError(new Error(`clamd replied: ${verdict}`)));
      };
      // A reply ends with a null byte. Act on it at once rather than waiting for clamd to close.
      socket.on('data', (data: Buffer) => {
        reply += data.toString('utf8');
        if (reply.includes('\0')) finish();
      });
      socket.on('end', finish);

      socket.connect(this.port, this.host, () => {
        socket.write('zINSTREAM\0');
        for (let offset = 0; offset < bytes.length; offset += CHUNK) {
          const chunk = bytes.subarray(offset, offset + CHUNK);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.length);
          socket.write(size);
          socket.write(chunk);
        }
        // The zero-length chunk ends the stream. The connection stays open for the verdict, as
        // clamdscan does: some proxies, including Docker Desktop's, drop a half-closed connection
        // before the daemon can reply.
        socket.write(Buffer.alloc(4));
      });
    });
  }
}

/**
 * Development and test stand-in. It recognises only the industry-standard EICAR test file, so the
 * whole rejection path can be exercised without running ClamAV. Production refuses to start with
 * it.
 */
export class EicarOnlyScanner implements MalwareScanner {
  scan(bytes: Uint8Array): Promise<ScanResult> {
    const text = Buffer.from(bytes).toString('latin1');
    return Promise.resolve(
      text.includes(EICAR_TEST_STRING)
        ? { clean: false, signature: 'Eicar-Test-Signature' }
        : { clean: true },
    );
  }
}

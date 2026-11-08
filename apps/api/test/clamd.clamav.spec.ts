import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ClamdScanner } from '../src/platform/scanning/scanner.js';
import { EICAR_TEST_STRING } from '../src/platform/scanning/eicar.js';

/**
 * The real ClamAV daemon, with the signature database shipped in its image. It needs 1 to 2 GB of
 * memory, so it runs as its own suite: `pnpm --filter @zewarhub/api test:clamav`.
 */
describe('ClamAV, for real', () => {
  let clamav: StartedTestContainer;
  let scanner: ClamdScanner;

  beforeAll(async () => {
    clamav = await new GenericContainer('clamav/clamav:1.5.4-debian13-slim')
      .withEnvironment({ CLAMAV_NO_FRESHCLAMD: 'true', CLAMAV_NO_MILTERD: 'true' })
      .withExposedPorts(3310)
      // The port opens before the signatures load. This line is printed once clamd can scan.
      .withWaitStrategy(
        Wait.forLogMessage('socket found, clamd started').withStartupTimeout(420_000),
      )
      .withStartupTimeout(300_000)
      .start();
    // On Windows, "localhost" can resolve to IPv6, where Docker accepts and then drops the
    // connection. The IPv4 address reaches clamd reliably.
    const host = clamav.getHost() === 'localhost' ? '127.0.0.1' : clamav.getHost();
    scanner = new ClamdScanner(host, clamav.getMappedPort(3310));
  }, 600_000);

  afterAll(async () => {
    await clamav.stop();
  });

  it('detects the EICAR test file', async () => {
    const result = await scanner.scan(new TextEncoder().encode(EICAR_TEST_STRING));
    expect(result.clean).toBe(false);
    if (!result.clean) expect(result.signature).toMatch(/eicar/i);
  });

  it('passes an ordinary PDF', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');
    expect(await scanner.scan(pdf)).toEqual({ clean: true });
  });

  it('streams a larger file in many chunks', async () => {
    const big = new Uint8Array(3 * 1024 * 1024).fill(65);
    expect(await scanner.scan(big)).toEqual({ clean: true });
  });
});

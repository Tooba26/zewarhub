import { describe, expect, it, vi } from 'vitest';
import { apiTargetFor } from './api-proxy';
import { fetchApiStatus } from './api-status';
import { buildCsp, isTryOnPath, permissionsPolicy } from './csp';

const API = 'http://api:4000';

describe('apiTargetFor', () => {
  it('forwards API paths and keeps the query string', () => {
    const target = apiTargetFor({ pathname: '/api/v1/meta', search: '?a=1' }, API);
    expect(target?.toString()).toBe('http://api:4000/v1/meta?a=1');
  });

  it('ignores page routes, including lookalikes', () => {
    expect(apiTargetFor({ pathname: '/seller', search: '' }, API)).toBeNull();
    expect(apiTargetFor({ pathname: '/apiary', search: '' }, API)).toBeNull();
  });

  it('cannot be pointed at another host', () => {
    const target = apiTargetFor({ pathname: '/api//evil.example/x', search: '' }, API);
    expect(target?.host).toBe('api:4000');
  });

  it('fails loudly when not configured', () => {
    expect(() => apiTargetFor({ pathname: '/api/v1/meta', search: '' }, undefined)).toThrow(
      /API_INTERNAL_URL/,
    );
  });
});

describe('buildCsp', () => {
  it('allows scripts only by nonce in production', () => {
    const csp = buildCsp('abc', false);
    expect(csp).toContain("'nonce-abc'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    // WebAssembly and the camera are for the try-on page alone.
    expect(csp).not.toContain('wasm-unsafe-eval');
    expect(buildCsp('abc', false, undefined, false, true)).toMatch(
      /script-src[^;]*'wasm-unsafe-eval'/,
    );
    expect(buildCsp('abc', false, undefined, false, true)).not.toMatch(/'unsafe-eval'/);
    expect(isTryOnPath('/ur/try-on')).toBe(true);
    expect(isTryOnPath('/en/try-on/x')).toBe(false);
    expect(isTryOnPath('/en/match')).toBe(false);
    expect(permissionsPolicy(false)).toBe('camera=(), microphone=(), geolocation=()');
    expect(permissionsPolicy(true)).toBe('camera=(self), microphone=(), geolocation=()');
  });

  it('allows eval only in development', () => {
    expect(buildCsp('abc', true)).toContain('unsafe-eval');
  });

  it('allows Cloudflare Turnstile only when a CAPTCHA is configured', () => {
    expect(buildCsp('abc', false)).toContain("frame-src 'none'");
    expect(buildCsp('abc', false)).not.toContain('challenges.cloudflare.com');
    const withCaptcha = buildCsp('abc', false, undefined, true);
    expect(withCaptcha).toContain('frame-src https://challenges.cloudflare.com');
    expect(withCaptcha).toMatch(/script-src[^;]*https:\/\/challenges\.cloudflare\.com/);
  });
});

describe('fetchApiStatus', () => {
  const meta = { service: 'zewarhub-api', apiVersion: 'v1', release: 'test' };
  const respondWith = (body: unknown, status = 200) =>
    vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));

  it('reports connected for a valid response', async () => {
    await expect(fetchApiStatus(API, respondWith(meta))).resolves.toEqual({
      state: 'connected',
      meta,
    });
  });

  it('reports unavailable for an error status', async () => {
    await expect(fetchApiStatus(API, respondWith({}, 500))).resolves.toEqual({
      state: 'unavailable',
    });
  });

  it('reports unavailable for a response that breaks the contract', async () => {
    await expect(fetchApiStatus(API, respondWith({ service: 'other' }))).resolves.toEqual({
      state: 'unavailable',
    });
  });

  it('reports unavailable when the network fails', async () => {
    const failing = vi.fn<typeof fetch>().mockRejectedValue(new Error('refused'));
    await expect(fetchApiStatus(API, failing)).resolves.toEqual({ state: 'unavailable' });
  });

  it('reports unavailable when not configured', async () => {
    await expect(fetchApiStatus(undefined)).resolves.toEqual({ state: 'unavailable' });
  });
});

describe('content security policy for uploads', () => {
  it('allows connections to the storage origin only, never a path or any other site', () => {
    const csp = buildCsp('abc', false, 'http://localhost:58333/some/path');
    const connect = /connect-src ([^;]+)/.exec(csp)?.[1] ?? '';
    expect(connect.split(' ')).toEqual(["'self'", 'http://localhost:58333']);
  });

  it('shows photos and videos from the storage origin only', () => {
    const csp = buildCsp('abc', false, 'http://localhost:58333/some/path');
    expect(/img-src ([^;]+)/.exec(csp)?.[1]).toBe("'self' data: blob: http://localhost:58333");
    expect(/media-src ([^;]+)/.exec(csp)?.[1]).toBe("'self' http://localhost:58333");
  });

  it('allows nothing extra when no storage origin is configured', () => {
    expect(/connect-src ([^;]+)/.exec(buildCsp('abc', false))?.[1]).toBe("'self'");
  });
});

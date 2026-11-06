import { describe, expect, it } from 'vitest';
import { parseValkeyUrl } from './connection.js';

describe('parseValkeyUrl', () => {
  it('parses a plain URL', () => {
    expect(parseValkeyUrl('redis://valkey:6379')).toEqual({ host: 'valkey', port: 6379 });
  });

  it('defaults the port', () => {
    expect(parseValkeyUrl('redis://valkey').port).toBe(6379);
  });

  it('decodes credentials and reads the database', () => {
    expect(parseValkeyUrl('redis://user:p%40ss@valkey:6380/2')).toEqual({
      host: 'valkey',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 2,
    });
  });

  it('enables TLS for rediss', () => {
    expect(parseValkeyUrl('rediss://valkey:6380').tls).toEqual({});
  });
});

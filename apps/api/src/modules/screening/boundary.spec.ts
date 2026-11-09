import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A second guard beside the lint rule: no file in screening may import from the applications
 * module, where the status workflow lives. If this fails, screening could change a store's status.
 */
describe('screening boundary', () => {
  it('never imports the status workflow or anything in applications', () => {
    const dir = import.meta.dirname;
    const offenders = readdirSync(dir)
      .filter((name) => name.endsWith('.ts') && name !== 'boundary.spec.ts')
      .filter((name) => {
        const source = readFileSync(join(dir, name), 'utf8');
        return /from\s+['"][^'"]*applications\//.test(source) || /StoreWorkflow/.test(source);
      });
    expect(offenders).toEqual([]);
  });
});

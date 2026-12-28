import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, SW_CACHE_VERSION } from '../version';

describe('App version synchronization', () => {
  it('matches package.json version and public/sw.js cache version', () => {
    const root = process.cwd();
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      version: string;
    };
    const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8');

    expect(pkg.version).toBe(APP_VERSION);
    expect(sw).toContain(`const CACHE_NAME = 'lingopace-shell-${SW_CACHE_VERSION}';`);
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__') continue;
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectTsFiles(fullPath));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      results.push(fullPath);
    }
  }
  return results;
}

const FORBIDDEN_IMPORTS = [
  /from\s+['"]react['"]/,
  /from\s+['"]react-dom['"]/,
  /from\s+['"][^'"]*adapters\//,
  /from\s+['"][^'"]*ui\//,
];

const FORBIDDEN_GLOBALS = [
  /\bwindow\b/,
  /\bdocument\b/,
  /\bnavigator\b/,
  /\bindexedDB\b/,
  /\bMediaRecorder\b/,
  /\bspeechSynthesis\b/,
];

describe('Ports & Adapters architecture boundary', () => {
  it('keeps src/core/ and src/ports/ 100% platform-agnostic', () => {
    const root = resolve(process.cwd(), 'src');
    const files = [
      ...collectTsFiles(join(root, 'core')),
      ...collectTsFiles(join(root, 'ports')),
    ];

    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const pattern of FORBIDDEN_IMPORTS) {
        expect(content, `${file} matched forbidden import ${pattern}`).not.toMatch(pattern);
      }
      for (const pattern of FORBIDDEN_GLOBALS) {
        expect(content, `${file} matched forbidden browser global ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});

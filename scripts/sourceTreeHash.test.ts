import { mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileHash, sourceTreeHash } from './sourceTreeHash';

const roots: string[] = [];

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'plan-a-way-hash-'));
  roots.push(root);
  mkdirSync(join(root, 'src', 'nested'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n');
  writeFileSync(join(root, 'src', 'nested', 'b.ts'), 'export const b = 2;\n');
  writeFileSync(join(root, 'outside.txt'), 'not hashed\n');
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('sourceTreeHash', () => {
  it('is deterministic regardless of input ordering', () => {
    const root = fixture();

    expect(sourceTreeHash(root, ['src/a.ts', 'src/nested'])).toBe(
      sourceTreeHash(root, ['src/nested', 'src/a.ts']),
    );
  });

  it('changes for hashed content and relative-path changes', () => {
    const root = fixture();
    const before = sourceTreeHash(root, ['src']);

    writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 3;\n');
    const contentChanged = sourceTreeHash(root, ['src']);
    expect(contentChanged).not.toBe(before);

    renameSync(join(root, 'src', 'a.ts'), join(root, 'src', 'renamed.ts'));
    expect(sourceTreeHash(root, ['src'])).not.toBe(contentChanged);
  });

  it('ignores files outside the explicit input set', () => {
    const root = fixture();
    const before = sourceTreeHash(root, ['src']);

    writeFileSync(join(root, 'outside.txt'), 'changed but still not hashed\n');
    expect(sourceTreeHash(root, ['src'])).toBe(before);
  });

  it('hashes one exact file with the same content sensitivity', () => {
    const root = fixture();
    const before = fileHash(root, 'src/a.ts');
    writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 4;\n');
    expect(fileHash(root, 'src/a.ts')).not.toBe(before);
  });
});

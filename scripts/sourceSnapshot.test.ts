import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_HASH_INPUTS } from './sourceTreeHash';
import { createSourceSnapshot } from './sourceSnapshot';

const roots: string[] = [];

function projectFixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'plan-a-way-snapshot-'));
  roots.push(root);
  for (const input of APP_HASH_INPUTS) {
    const path = join(root, input);
    if (input === 'src') {
      mkdirSync(join(path, 'lib'), { recursive: true });
      writeFileSync(join(path, 'lib', 'app.ts'), 'export const app = true;\n');
    } else {
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, `${input}\n`);
    }
  }
  writeFileSync(join(root, '.env'), 'SECRET=must-not-copy\n');
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist', 'bundle.js'), 'not source\n');
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('createSourceSnapshot', () => {
  it('copies every hashed path and a sorted manifest, excluding secrets and outputs', () => {
    const root = projectFixture();
    const output = join(root, '.superpowers', 'eval-runs', 'source-snapshots');
    const snapshot = createSourceSnapshot(root, output);
    const manifest = JSON.parse(readFileSync(snapshot.manifestPath, 'utf8')) as {
      id: string;
      hash: string;
      files: string[];
      createdAt: string;
    };

    expect(snapshot.id).toBe(`source-${snapshot.hash}`);
    expect(snapshot.directory).toBe(join(output, snapshot.hash));
    expect(manifest.id).toBe(snapshot.id);
    expect(manifest.hash).toBe(snapshot.hash);
    expect(manifest.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(manifest.files).toEqual([...manifest.files].sort());
    expect(manifest.files).toContain('src/lib/app.ts');
    expect(existsSync(join(snapshot.directory, 'src', 'lib', 'app.ts'))).toBe(true);
    expect(existsSync(join(snapshot.directory, '.env'))).toBe(false);
    expect(existsSync(join(snapshot.directory, 'dist'))).toBe(false);
  });

  it('is idempotent for one hash and creates a new directory after source changes', () => {
    const root = projectFixture();
    const output = join(root, '.superpowers', 'eval-runs', 'source-snapshots');
    const first = createSourceSnapshot(root, output);
    const firstManifest = readFileSync(first.manifestPath, 'utf8');
    const repeated = createSourceSnapshot(root, output);

    expect(repeated).toEqual(first);
    expect(readFileSync(repeated.manifestPath, 'utf8')).toBe(firstManifest);

    writeFileSync(join(root, 'src', 'lib', 'app.ts'), 'export const app = false;\n');
    const changed = createSourceSnapshot(root, output);
    expect(changed.hash).not.toBe(first.hash);
    expect(changed.directory).not.toBe(first.directory);
    expect(existsSync(first.directory)).toBe(true);
    expect(existsSync(changed.directory)).toBe(true);
  });
});

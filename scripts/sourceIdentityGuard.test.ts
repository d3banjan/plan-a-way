import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  sourceIdentityGuardPlugin,
  sourceIdentityStatus,
} from './sourceIdentityGuard';
import { sourceTreeHash } from './sourceTreeHash';

const roots: string[] = [];

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'plan-a-way-identity-'));
  roots.push(root);
  mkdirSync(join(root, 'scripts'), { recursive: true });
  mkdirSync(join(root, 'src', 'lib'), { recursive: true });
  writeFileSync(join(root, 'scripts', 'sourceIdentityGuard.ts'), 'guard-v1\n');
  writeFileSync(join(root, 'src', 'lib', 'buildInfo.ts'), 'build-info-v1\n');
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('source identity guard', () => {
  it('reports the startup snapshot current before source mutation and stale afterward', () => {
    const root = fixture();
    const inputs = ['scripts/sourceIdentityGuard.ts', 'src/lib/buildInfo.ts'];
    const startupHash = sourceTreeHash(root, inputs);
    const current = sourceIdentityStatus({
      root,
      startupHash,
      sourceSnapshotId: `source-${startupHash}`,
      inputs,
    });
    expect(current).toEqual({
      startupHash,
      currentHash: startupHash,
      sourceSnapshotId: `source-${startupHash}`,
      current: true,
    });

    writeFileSync(join(root, 'scripts', 'sourceIdentityGuard.ts'), 'guard-v2\n');
    expect(sourceIdentityStatus({
      root,
      startupHash,
      sourceSnapshotId: `source-${startupHash}`,
      inputs,
    })).toMatchObject({ startupHash, current: false });
  });

  it('serves only the no-store JSON authority endpoint and delegates other URLs', () => {
    const root = fixture();
    const inputs = ['scripts/sourceIdentityGuard.ts', 'src/lib/buildInfo.ts'];
    const startupHash = sourceTreeHash(root, inputs);
    const plugin = sourceIdentityGuardPlugin({
      root,
      startupHash,
      sourceSnapshotId: `source-${startupHash}`,
      inputs,
    });
    let middleware: ((req: unknown, res: unknown, next: () => void) => void) | undefined;
    const use = vi.fn((handler) => { middleware = handler; });
    const configure = plugin.configureServer;
    expect(typeof configure).toBe('function');
    if (typeof configure === 'function') {
      configure({ middlewares: { use } } as never);
    }

    const headers: Record<string, string> = {};
    let body = '';
    const response = {
      statusCode: 0,
      setHeader: (name: string, value: string) => { headers[name.toLowerCase()] = value; },
      end: (value: string) => { body = value; },
    };
    const next = vi.fn();
    middleware?.({ method: 'GET', url: '/__plan-a-way/source-identity' }, response, next);

    expect(next).not.toHaveBeenCalled();
    expect(response.statusCode).toBe(200);
    expect(headers['cache-control']).toBe('no-store');
    expect(headers['content-type']).toContain('application/json');
    expect(JSON.parse(body)).toEqual({
      startupHash,
      currentHash: startupHash,
      sourceSnapshotId: `source-${startupHash}`,
      current: true,
    });

    middleware?.({ method: 'GET', url: '/anything-else' }, response, next);
    expect(next).toHaveBeenCalledTimes(1);
    middleware?.({ method: 'POST', url: '/__plan-a-way/source-identity' }, response, next);
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('detects build-info replacement without relying on module-local history', () => {
    const root = fixture();
    const inputs = ['scripts/sourceIdentityGuard.ts', 'src/lib/buildInfo.ts'];
    const startupHash = sourceTreeHash(root, inputs);
    writeFileSync(join(root, 'src', 'lib', 'buildInfo.ts'), 'replacement module\n');

    const freshStatus = sourceIdentityStatus({
      root,
      startupHash,
      sourceSnapshotId: `source-${startupHash}`,
      inputs,
    });
    expect(freshStatus.current).toBe(false);
    expect(freshStatus.currentHash).not.toBe(startupHash);
  });
});

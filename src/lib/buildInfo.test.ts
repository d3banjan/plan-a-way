// @vitest-environment jsdom
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDefines } from '../../scripts/buildDefines';
import { APP_HASH_INPUTS, fileHash, sourceTreeHash } from '../../scripts/sourceTreeHash';
import {
  BUILD_INFO,
  assertBuildIdentityCurrent,
  registerSourceIdentityHmr,
} from './buildInfo';

const roots: string[] = [];

function projectFixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'plan-a-way-build-info-'));
  roots.push(root);
  for (const input of APP_HASH_INPUTS) {
    const path = join(root, input);
    if (input === 'src') {
      mkdirSync(join(path, 'lib', 'llm', 'models'), { recursive: true });
      writeFileSync(join(path, 'lib', 'llm', 'prompt.ts'), 'prompt source\n');
      writeFileSync(join(path, 'lib', 'llm', 'schema.ts'), 'schema source\n');
      writeFileSync(join(path, 'lib', 'llm', 'models', 'policy.ts'), 'policy source\n');
    } else {
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, `${input}\n`);
    }
  }
  return root;
}

function status(overrides: Record<string, unknown> = {}): Response {
  const startupHash = BUILD_INFO.appBuildId.replace(/^local-uncommitted:/, '')
    .replace(/^test-fixture:/, '');
  return new Response(JSON.stringify({
    startupHash,
    currentHash: startupHash,
    sourceSnapshotId: BUILD_INFO.sourceSnapshotId,
    current: true,
    ...overrides,
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('build identity', () => {
  it('injects exact source hashes and exposes a frozen nonempty build record', () => {
    const root = projectFixture();
    const tree = sourceTreeHash(root);
    const defines = buildDefines(root, `source-${tree}`);

    expect(defines).toEqual({
      __APP_BUILD_ID__: JSON.stringify(`local-uncommitted:${tree}`),
      __PROMPT_SOURCE_HASH__: JSON.stringify(fileHash(root, 'src/lib/llm/prompt.ts')),
      __OP_SCHEMA_SOURCE_HASH__: JSON.stringify(fileHash(root, 'src/lib/llm/schema.ts')),
      __MODEL_POLICY_SOURCE_HASH__: JSON.stringify(fileHash(root, 'src/lib/llm/models/policy.ts')),
      __SOURCE_SNAPSHOT_ID__: JSON.stringify(`source-${tree}`),
    });
    expect(Object.isFrozen(BUILD_INFO)).toBe(true);
    expect(BUILD_INFO).toEqual({
      appBuildId: expect.any(String),
      promptHash: expect.any(String),
      operationSchemaHash: expect.any(String),
      modelPolicyHash: expect.any(String),
      sourceSnapshotId: expect.any(String),
    });
    expect(Object.values(BUILD_INFO).every((value) => value.length > 0)).toBe(true);
  });

  it('accepts only an authoritative current response matching startup hash and snapshot', async () => {
    const fetchImpl = vi.fn(async () => status());
    await expect(assertBuildIdentityCurrent(fetchImpl as typeof fetch)).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith(
      '/__plan-a-way/source-identity',
      { cache: 'no-store' },
    );
  });

  it.each([
    ['server says stale', { current: false }],
    ['startup hash differs', { startupHash: 'different' }],
    ['snapshot differs', { sourceSnapshotId: 'source-different' }],
    ['current hash differs', { currentHash: 'different' }],
  ])('rejects %s even for a fresh verifier after reload', async (_label, overrides) => {
    const fetchImpl = vi.fn(async () => status(overrides));
    await expect(assertBuildIdentityCurrent(fetchImpl as typeof fetch)).rejects.toThrow(
      'Source changed after dev-server snapshot; restart the dev server before running evaluations.',
    );
  });

  it('rejects malformed and unavailable guard responses', async () => {
    const malformed = vi.fn(async () => new Response('{', { status: 200 }));
    await expect(assertBuildIdentityCurrent(malformed as typeof fetch)).rejects.toThrow(
      'Source changed after dev-server snapshot; restart the dev server before running evaluations.',
    );

    const unavailable = vi.fn(async () => { throw new TypeError('offline'); });
    await expect(assertBuildIdentityCurrent(unavailable as typeof fetch)).rejects.toThrow(
      'Source changed after dev-server snapshot; restart the dev server before running evaluations.',
    );
  });

  it('records both HMR invalidation events as a fast-failure hint', () => {
    const handlers = new Map<string, () => void>();
    const storage = { setItem: vi.fn() };
    registerSourceIdentityHmr({
      on: (event, handler) => handlers.set(event, handler),
    }, storage);

    handlers.get('vite:beforeUpdate')?.();
    handlers.get('vite:beforeFullReload')?.();
    expect(storage.setItem).toHaveBeenNthCalledWith(
      1,
      'plan-a-way.stale-source-snapshot',
      BUILD_INFO.sourceSnapshotId,
    );
    expect(storage.setItem).toHaveBeenNthCalledWith(
      2,
      'plan-a-way.stale-source-snapshot',
      BUILD_INFO.sourceSnapshotId,
    );
  });

  it('lets the authoritative server clear a stale HMR hint after a restart of identical source', async () => {
    sessionStorage.setItem(
      'plan-a-way.stale-source-snapshot',
      BUILD_INFO.sourceSnapshotId,
    );
    const fetchImpl = vi.fn(async () => status());

    await expect(assertBuildIdentityCurrent(fetchImpl as typeof fetch))
      .resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('bypasses the mutable dev-server guard only for production builds', async () => {
    const fetchImpl = vi.fn();
    await expect(assertBuildIdentityCurrent(fetchImpl as typeof fetch, true))
      .resolves.toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

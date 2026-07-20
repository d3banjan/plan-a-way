export interface BuildInfo {
  readonly appBuildId: string;
  readonly promptHash: string;
  readonly operationSchemaHash: string;
  readonly modelPolicyHash: string;
  readonly sourceSnapshotId: string;
}

interface SourceIdentityResponse {
  startupHash: string;
  currentHash: string;
  sourceSnapshotId: string;
  current: boolean;
}

interface HmrEvents {
  on(event: 'vite:beforeUpdate' | 'vite:beforeFullReload', handler: () => void): void;
}

interface SourceIdentityStorage {
  setItem(key: string, value: string): void;
  getItem?(key: string): string | null;
}

const STALE_SNAPSHOT_KEY = 'plan-a-way.stale-source-snapshot';
const STALE_SOURCE_MESSAGE =
  'Source changed after dev-server snapshot; restart the dev server before running evaluations.';

export const BUILD_INFO: Readonly<BuildInfo> = Object.freeze({
  appBuildId: __APP_BUILD_ID__,
  promptHash: __PROMPT_SOURCE_HASH__,
  operationSchemaHash: __OP_SCHEMA_SOURCE_HASH__,
  modelPolicyHash: __MODEL_POLICY_SOURCE_HASH__,
  sourceSnapshotId: __SOURCE_SNAPSHOT_ID__,
});

function startupHash(): string {
  const separator = BUILD_INFO.appBuildId.indexOf(':');
  return separator >= 0
    ? BUILD_INFO.appBuildId.slice(separator + 1)
    : BUILD_INFO.appBuildId;
}

function isSourceIdentityResponse(value: unknown): value is SourceIdentityResponse {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate.startupHash === 'string'
    && typeof candidate.currentHash === 'string'
    && typeof candidate.sourceSnapshotId === 'string'
    && typeof candidate.current === 'boolean';
}

function clearMatchingStaleSnapshotHint(): void {
  try {
    if (
      typeof sessionStorage !== 'undefined'
      && sessionStorage.getItem(STALE_SNAPSHOT_KEY) === BUILD_INFO.sourceSnapshotId
    ) {
      sessionStorage.removeItem(STALE_SNAPSHOT_KEY);
    }
  } catch {
    // The verified server response remains authoritative without browser storage.
  }
}

export async function assertBuildIdentityCurrent(
  fetchImpl: typeof fetch = fetch,
  production = import.meta.env.PROD,
): Promise<void> {
  if (production) return;

  try {
    const response = await fetchImpl('/__plan-a-way/source-identity', {
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(STALE_SOURCE_MESSAGE);

    const body: unknown = await response.json();
    const expectedHash = startupHash();
    if (
      !isSourceIdentityResponse(body)
      || !body.current
      || body.startupHash !== expectedHash
      || body.currentHash !== expectedHash
      || body.sourceSnapshotId !== BUILD_INFO.sourceSnapshotId
    ) {
      throw new Error(STALE_SOURCE_MESSAGE);
    }
    clearMatchingStaleSnapshotHint();
  } catch {
    throw new Error(STALE_SOURCE_MESSAGE);
  }
}

export function registerSourceIdentityHmr(
  hot: HmrEvents,
  storage: SourceIdentityStorage = sessionStorage,
): void {
  const markStale = (): void => {
    try {
      storage.setItem(STALE_SNAPSHOT_KEY, BUILD_INFO.sourceSnapshotId);
    } catch {
      // The HTTP guard remains authoritative when browser storage is unavailable.
    }
  };
  hot.on('vite:beforeUpdate', markStale);
  hot.on('vite:beforeFullReload', markStale);
}

if (import.meta.hot && typeof sessionStorage !== 'undefined') {
  registerSourceIdentityHmr(import.meta.hot, sessionStorage);
}

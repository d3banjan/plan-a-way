import { fileHash, sourceTreeHash } from './sourceTreeHash';

export function buildDefines(
  root: string,
  sourceSnapshotId: string,
): Record<string, string> {
  return {
    __APP_BUILD_ID__: JSON.stringify(`local-uncommitted:${sourceTreeHash(root)}`),
    __PROMPT_SOURCE_HASH__: JSON.stringify(
      fileHash(root, 'src/lib/llm/prompt.ts'),
    ),
    __OP_SCHEMA_SOURCE_HASH__: JSON.stringify(
      fileHash(root, 'src/lib/llm/schema.ts'),
    ),
    __MODEL_POLICY_SOURCE_HASH__: JSON.stringify(
      fileHash(root, 'src/lib/llm/models/policy.ts'),
    ),
    __SOURCE_SNAPSHOT_ID__: JSON.stringify(sourceSnapshotId),
  };
}

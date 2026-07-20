import type { Plugin } from 'vite';
import { APP_HASH_INPUTS, sourceTreeHash } from './sourceTreeHash';

export interface SourceIdentityStatus {
  startupHash: string;
  currentHash: string;
  sourceSnapshotId: string;
  current: boolean;
}

interface SourceIdentityInput {
  root: string;
  startupHash: string;
  sourceSnapshotId: string;
  inputs?: readonly string[];
}

export function sourceIdentityStatus(
  input: SourceIdentityInput,
): SourceIdentityStatus {
  let currentHash = 'unavailable';
  try {
    currentHash = sourceTreeHash(input.root, input.inputs ?? APP_HASH_INPUTS);
  } catch {
    // Missing or unreadable source must fail the identity check without exposing paths.
  }
  return {
    startupHash: input.startupHash,
    currentHash,
    sourceSnapshotId: input.sourceSnapshotId,
    current: currentHash === input.startupHash
      && input.sourceSnapshotId === `source-${input.startupHash}`,
  };
}

export function sourceIdentityGuardPlugin(input: SourceIdentityInput): Plugin {
  return {
    name: 'plan-a-way-source-identity-guard',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (
          request.method !== 'GET'
          || request.url !== '/__plan-a-way/source-identity'
        ) {
          next();
          return;
        }

        response.statusCode = 200;
        response.setHeader('cache-control', 'no-store');
        response.setHeader('content-type', 'application/json; charset=utf-8');
        response.end(JSON.stringify(sourceIdentityStatus(input)));
      });
    },
  };
}

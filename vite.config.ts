import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { buildDefines } from './scripts/buildDefines';
import { sourceIdentityGuardPlugin } from './scripts/sourceIdentityGuard';
import { createSourceSnapshot } from './scripts/sourceSnapshot';

const root = process.cwd();
const snapshot = createSourceSnapshot(
  root,
  '.superpowers/eval-runs/source-snapshots',
);

export default defineConfig({
  base: './',
  define: buildDefines(root, snapshot.id),
  plugins: [
    sourceIdentityGuardPlugin({
      root,
      startupHash: snapshot.hash,
      sourceSnapshotId: snapshot.id,
    }),
    svelte(),
  ],
});

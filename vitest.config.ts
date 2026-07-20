import { configDefaults, defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { buildDefines } from './scripts/buildDefines';
import { sourceTreeHash } from './scripts/sourceTreeHash';

const root = process.cwd();
const treeHash = sourceTreeHash(root);
const fixtureId = `test-fixture:${treeHash}`;
const fixtureDefines = buildDefines(root, fixtureId);

export default defineConfig({
  define: {
    ...fixtureDefines,
    __APP_BUILD_ID__: JSON.stringify(fixtureId),
  },
  plugins: [svelte(), svelteTesting()],
  test: {
    environment: 'node',
    exclude: [...configDefaults.exclude, '.superpowers/**'],
  },
});

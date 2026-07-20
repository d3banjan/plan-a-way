import { describe, expect, it } from 'vitest';
import manifest from '../ui/fonts/noto-color-emoji-subset.json';

const emojiCluster =
  /\p{Extended_Pictographic}(?:\uFE0E|\uFE0F)?(?:\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0E|\uFE0F)?(?:\p{Emoji_Modifier})?)*/gu;

const rawCorpus = import.meta.glob<string>('../../**/*.{ts,svelte}', {
  eager: true,
  import: 'default',
  query: '?raw',
});

function sourcePath(path: string): string {
  const absolutePath = new URL(path, import.meta.url).pathname;
  const sourceRoot = absolutePath.lastIndexOf('/src/');
  if (sourceRoot < 0) throw new Error(`production source is outside src: ${path}`);
  return absolutePath.slice(sourceRoot + 1);
}

const corpus = Object.entries(rawCorpus)
  .filter(([path]) => !/\.test(?:[.-]|$)/.test(path))
  .map(([path, source]) => ({ path: sourcePath(path), source }))
  .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));

describe('local emoji subset corpus gate', () => {
  it('records every production TypeScript and Svelte source scanned by the generator', () => {
    expect(manifest.generator.sourceFiles).toEqual(corpus.map(({ path }) => path));
  });

  it('contains every emoji cluster used in the production corpus', () => {
    const corpusGlyphs = new Set<string>();

    for (const { source } of corpus) {
      for (const match of source.matchAll(emojiCluster)) corpusGlyphs.add(match[0]);
    }

    expect(new Set(manifest.glyphs)).toEqual(corpusGlyphs);
  });
});

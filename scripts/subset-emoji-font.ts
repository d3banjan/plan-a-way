import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FONTTOOLS_VERSION = '4.63.0';
const DEFAULT_SOURCE_FONT = '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf';
const OUTPUT_DIR = resolve('src/lib/ui/fonts');
const OUTPUT_FONT = join(OUTPUT_DIR, 'noto-color-emoji-subset.woff2');
const OUTPUT_MANIFEST = join(OUTPUT_DIR, 'noto-color-emoji-subset.json');
const OUTPUT_GLYPHS = join(OUTPUT_DIR, 'noto-color-emoji-glyphs.txt');
const emojiCluster = /\p{Extended_Pictographic}(?:\uFE0E|\uFE0F)?(?:\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0E|\uFE0F)?(?:\p{Emoji_Modifier})?)*/gu;

const codepoints = (value: string): number[] => Array.from(value, (character) => (
  character.codePointAt(0)!
));

const compareGlyphs = (left: string, right: string): number => {
  const a = codepoints(left);
  const b = codepoints(right);
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return a.length - b.length;
};

const sha256 = (bytes: Uint8Array): string => (
  createHash('sha256').update(bytes).digest('hex')
);

const sourceFont = Bun.env.PAW_EMOJI_SOURCE_FONT ?? DEFAULT_SOURCE_FONT;
const sourceFiles = [
  ...new Bun.Glob('src/**/*.ts').scanSync({ cwd: '.', onlyFiles: true }),
  ...new Bun.Glob('src/**/*.svelte').scanSync({ cwd: '.', onlyFiles: true }),
]
  .filter((path) => !/\.test(?:[.-]|$)/.test(path))
  .sort();
const glyphSet = new Set<string>();

for (const sourceFile of sourceFiles) {
  const source = await readFile(sourceFile, 'utf8');
  for (const match of source.matchAll(emojiCluster)) glyphSet.add(match[0]);
}

const glyphs = [...glyphSet].sort(compareGlyphs);
if (glyphs.length === 0) throw new Error('No emoji found in demo/UI source');

await mkdir(OUTPUT_DIR, { recursive: true });
const tempDirectory = await mkdtemp(join(tmpdir(), 'plan-a-way-emoji-'));
const subsetText = join(tempDirectory, 'emoji.txt');

try {
  await writeFile(subsetText, glyphs.join(''), 'utf8');
  const command = [
    'uvx',
    '--from',
    `fonttools[woff]==${FONTTOOLS_VERSION}`,
    'pyftsubset',
    sourceFont,
    `--text-file=${subsetText}`,
    `--output-file=${OUTPUT_FONT}`,
    '--flavor=woff2',
    '--layout-features=*',
    '--canonical-order',
    '--no-recalc-timestamp',
  ];
  const process = Bun.spawn(command, { stdout: 'inherit', stderr: 'inherit' });
  const exitCode = await process.exited;
  if (exitCode !== 0) throw new Error(`FontTools exited with code ${exitCode}`);
} finally {
  await rm(tempDirectory, { recursive: true, force: true });
}

const [sourceBytes, outputBytes, sourceStats, outputStats] = await Promise.all([
  readFile(sourceFont),
  readFile(OUTPUT_FONT),
  stat(sourceFont),
  stat(OUTPUT_FONT),
]);
const glyphLines = glyphs.map((glyph) => (
  `${glyph}\t${codepoints(glyph).map((point) => `U+${point.toString(16).toUpperCase().padStart(4, '0')}`).join(' ')}`
));
const manifest = {
  schemaVersion: 1,
  family: 'Planner Emoji Subset',
  upstream: 'https://github.com/googlefonts/noto-emoji',
  license: 'SIL Open Font License 1.1',
  copyright: 'Copyright 2013–2017 Google Inc. and Noto Emoji contributors',
  source: {
    distribution: 'Ubuntu package fonts-noto-color-emoji 2.047-0ubuntu0.24.04.1',
    path: sourceFont,
    bytes: sourceStats.size,
    sha256: sha256(sourceBytes),
  },
  generator: {
    tool: 'fonttools subset',
    version: FONTTOOLS_VERSION,
    sourceFiles,
    options: [
      '--flavor=woff2',
      '--layout-features=*',
      '--canonical-order',
      '--no-recalc-timestamp',
    ],
  },
  glyphs,
  codepoints: Object.fromEntries(glyphs.map((glyph) => [
    glyph,
    codepoints(glyph).map((point) => `U+${point.toString(16).toUpperCase().padStart(4, '0')}`),
  ])),
  output: {
    file: 'noto-color-emoji-subset.woff2',
    bytes: outputStats.size,
    sha256: sha256(outputBytes),
  },
};

await Promise.all([
  writeFile(OUTPUT_GLYPHS, `${glyphLines.join('\n')}\n`, 'utf8'),
  writeFile(OUTPUT_MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
]);

console.log(`Wrote ${OUTPUT_FONT} (${outputStats.size} bytes, ${glyphs.length} emoji clusters)`);

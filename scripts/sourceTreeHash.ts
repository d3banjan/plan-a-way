import { createHash } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import {
  isAbsolute,
  posix,
  relative,
  resolve,
  sep,
} from 'node:path';

export const APP_HASH_INPUTS = [
  'bun.lock',
  'index.html',
  'package.json',
  'scripts/buildDefines.ts',
  'scripts/sourceIdentityGuard.ts',
  'scripts/sourceTreeHash.ts',
  'scripts/sourceSnapshot.ts',
  'svelte.config.js',
  'tsconfig.json',
  'vite.config.ts',
  'src',
] as const;

export interface SourceTreeEntry {
  readonly relativePath: string;
  readonly bytes: Buffer;
}

const FORBIDDEN_SEGMENTS = new Set([
  '.git',
  '.superpowers',
  'dist',
  'node_modules',
]);

function isEnvironmentFile(name: string): boolean {
  return name === '.env' || name.startsWith('.env.');
}

function normalizedInput(input: string): string {
  if (!input || input.includes('\0')) {
    throw new Error('Source hash inputs must be non-empty relative paths');
  }
  const slashPath = input.replaceAll('\\', '/');
  if (
    posix.isAbsolute(slashPath)
    || isAbsolute(input)
    || /^[A-Za-z]:\//.test(slashPath)
  ) {
    throw new Error(`Source hash input must be relative: ${input}`);
  }
  const normalized = posix.normalize(slashPath);
  if (
    normalized === '.'
    || normalized === '..'
    || normalized.startsWith('../')
  ) {
    throw new Error(`Source hash input escapes the project root: ${input}`);
  }
  const segments = normalized.split('/');
  if (
    segments.some((segment) => FORBIDDEN_SEGMENTS.has(segment))
    || segments.some(isEnvironmentFile)
  ) {
    throw new Error(`Source hash input is not an application source: ${input}`);
  }
  return normalized;
}

function posixRelative(root: string, absolutePath: string): string {
  return relative(root, absolutePath).split(sep).join('/');
}

function comparePaths(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function walkSource(
  root: string,
  absolutePath: string,
  entries: Map<string, SourceTreeEntry>,
): void {
  const stat = lstatSync(absolutePath);
  if (stat.isSymbolicLink()) {
    throw new Error(`Source hash inputs may not contain symbolic links: ${posixRelative(root, absolutePath)}`);
  }
  if (stat.isFile()) {
    const relativePath = posixRelative(root, absolutePath);
    entries.set(relativePath, {
      relativePath,
      bytes: readFileSync(absolutePath),
    });
    return;
  }
  if (!stat.isDirectory()) {
    throw new Error(`Unsupported source hash input: ${posixRelative(root, absolutePath)}`);
  }

  for (const child of readdirSync(absolutePath, { withFileTypes: true })) {
    if (
      FORBIDDEN_SEGMENTS.has(child.name)
      || isEnvironmentFile(child.name)
    ) continue;
    walkSource(root, resolve(absolutePath, child.name), entries);
  }
}

export function sourceTreeEntries(
  root: string,
  inputs: readonly string[] = APP_HASH_INPUTS,
): readonly SourceTreeEntry[] {
  const projectRoot = resolve(root);
  const normalized = [...new Set(inputs.map(normalizedInput))].sort();
  const entries = new Map<string, SourceTreeEntry>();

  for (const input of normalized) {
    const absolutePath = resolve(projectRoot, ...input.split('/'));
    const fromRoot = relative(projectRoot, absolutePath);
    if (
      fromRoot === '..'
      || fromRoot.startsWith(`..${sep}`)
      || isAbsolute(fromRoot)
    ) {
      throw new Error(`Source hash input escapes the project root: ${input}`);
    }
    walkSource(projectRoot, absolutePath, entries);
  }
  return [...entries.values()].sort((left, right) => (
    comparePaths(left.relativePath, right.relativePath)
  ));
}

export function sourceEntriesHash(entries: readonly SourceTreeEntry[]): string {
  const hash = createHash('sha256');
  for (const entry of [...entries].sort((left, right) => (
    comparePaths(left.relativePath, right.relativePath)
  ))) {
    hash.update(entry.relativePath, 'utf8');
    hash.update('\0');
    hash.update(entry.bytes);
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function sourceTreeHash(
  root: string,
  inputs: readonly string[] = APP_HASH_INPUTS,
): string {
  return sourceEntriesHash(sourceTreeEntries(root, inputs));
}

export function fileHash(root: string, relativePath: string): string {
  const normalized = normalizedInput(relativePath);
  const entries = sourceTreeEntries(root, [normalized]);
  if (entries.length !== 1 || entries[0].relativePath !== normalized) {
    throw new Error(`Expected one exact source file: ${relativePath}`);
  }
  return sourceEntriesHash(entries);
}

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import {
  APP_HASH_INPUTS,
  sourceEntriesHash,
  sourceTreeEntries,
  type SourceTreeEntry,
} from './sourceTreeHash';

export interface SourceSnapshot {
  id: string;
  hash: string;
  directory: string;
  manifestPath: string;
}

interface SourceSnapshotManifest {
  id: string;
  hash: string;
  files: string[];
  createdAt: string;
}

function snapshotFiles(directory: string, current = directory): string[] {
  const files: string[] = [];
  for (const child of readdirSync(current, { withFileTypes: true })) {
    const childPath = join(current, child.name);
    if (child.isSymbolicLink()) {
      throw new Error('Source snapshots may not contain symbolic links');
    }
    if (child.isDirectory()) files.push(...snapshotFiles(directory, childPath));
    else if (
      child.isFile()
      && !(current === directory && child.name === 'manifest.json')
    ) {
      files.push(relative(directory, childPath).split(sep).join('/'));
    }
  }
  return files.sort();
}

function validateExistingSnapshot(
  snapshot: SourceSnapshot,
  entries: readonly SourceTreeEntry[],
): void {
  let manifest: SourceSnapshotManifest;
  try {
    manifest = JSON.parse(readFileSync(snapshot.manifestPath, 'utf8')) as SourceSnapshotManifest;
  } catch {
    throw new Error(`Existing source snapshot is incomplete: ${snapshot.hash}`);
  }

  const files = entries.map((entry) => entry.relativePath);
  if (
    manifest.id !== snapshot.id
    || manifest.hash !== snapshot.hash
    || typeof manifest.createdAt !== 'string'
    || JSON.stringify(manifest.files) !== JSON.stringify(files)
    || JSON.stringify(snapshotFiles(snapshot.directory)) !== JSON.stringify(files)
  ) {
    throw new Error(`Existing source snapshot does not match its hash: ${snapshot.hash}`);
  }
  for (const entry of entries) {
    if (!readFileSync(join(snapshot.directory, ...entry.relativePath.split('/'))).equals(entry.bytes)) {
      throw new Error(`Existing source snapshot content does not match its hash: ${snapshot.hash}`);
    }
  }
}

export function createSourceSnapshot(
  root: string,
  outputRoot: string,
  inputs: readonly string[] = APP_HASH_INPUTS,
): SourceSnapshot {
  const projectRoot = resolve(root);
  const snapshotRoot = resolve(outputRoot);
  for (const input of inputs) {
    const absoluteInput = resolve(
      projectRoot,
      ...input.replaceAll('\\', '/').split('/'),
    );
    const inputToOutput = relative(absoluteInput, snapshotRoot);
    if (
      inputToOutput === ''
      || (
        inputToOutput !== '..'
        && !inputToOutput.startsWith(`..${sep}`)
        && !isAbsolute(inputToOutput)
      )
    ) {
      throw new Error('Source snapshot output must be outside hashed inputs');
    }
  }
  const entries = sourceTreeEntries(root, inputs);
  const hash = sourceEntriesHash(entries);
  const directory = join(snapshotRoot, hash);
  const snapshot: SourceSnapshot = {
    id: `source-${hash}`,
    hash,
    directory,
    manifestPath: join(directory, 'manifest.json'),
  };

  if (existsSync(directory)) {
    validateExistingSnapshot(snapshot, entries);
    return snapshot;
  }

  mkdirSync(snapshotRoot, { recursive: true });
  const temporary = mkdtempSync(join(snapshotRoot, `.${hash}-`));
  try {
    for (const entry of entries) {
      const destination = join(temporary, ...entry.relativePath.split('/'));
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, entry.bytes);
    }
    const manifest: SourceSnapshotManifest = {
      id: snapshot.id,
      hash,
      files: entries.map((entry) => entry.relativePath),
      createdAt: new Date().toISOString(),
    };
    writeFileSync(
      join(temporary, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    renameSync(temporary, directory);
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    if (existsSync(directory)) {
      validateExistingSnapshot(snapshot, entries);
      return snapshot;
    }
    throw error;
  }
  return snapshot;
}

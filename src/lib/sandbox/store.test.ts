import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';
import { createSandbox } from './store';
import type { ResolvedOp, SandboxState } from './types';

const seed: SandboxState = { events: [] };
const add = (id: string): ResolvedOp[] => [
  { op: 'add_event', id, title: id, start: '2026-07-18T10:00:00', end: '2026-07-18T10:30:00' },
];

describe('createSandbox', () => {
  it('commit applies a batch', () => {
    const sandbox = createSandbox(seed);
    sandbox.commit(add('a'));
    expect(get(sandbox).events.map((event) => event.id)).toEqual(['a']);
  });

  it('undo and redo walk the log', () => {
    const sandbox = createSandbox(seed);
    sandbox.commit(add('a'));
    sandbox.commit(add('b'));
    expect(get(sandbox).events).toHaveLength(2);
    sandbox.undo();
    expect(get(sandbox).events.map((event) => event.id)).toEqual(['a']);
    sandbox.redo();
    expect(get(sandbox).events.map((event) => event.id)).toEqual(['a', 'b']);
  });

  it('commit after undo truncates the redo tail', () => {
    const sandbox = createSandbox(seed);
    sandbox.commit(add('a'));
    sandbox.commit(add('b'));
    sandbox.undo();
    sandbox.commit(add('c'));
    expect(get(sandbox).events.map((event) => event.id)).toEqual(['a', 'c']);
    expect(sandbox.canRedo()).toBe(false);
  });

  it('canUndo/canRedo reflect the ends', () => {
    const sandbox = createSandbox(seed);
    expect(sandbox.canUndo()).toBe(false);
    sandbox.commit(add('a'));
    expect(sandbox.canUndo()).toBe(true);
    expect(sandbox.canRedo()).toBe(false);
  });

  it('isolates the store from later seed mutation', () => {
    const mutableSeed: SandboxState = {
      events: [
        {
          id: 'seed',
          kind: 'event',
          title: 'Original',
          start: '2026-07-18T08:00:00',
          end: '2026-07-18T08:30:00',
          location: 'Desk',
        },
      ],
    };
    const sandbox = createSandbox(mutableSeed);

    mutableSeed.events[0].title = 'Mutated';
    mutableSeed.events.push({
      id: 'late',
      kind: 'note',
      title: 'Late mutation',
      start: null,
      end: null,
    });

    expect(sandbox.snapshot()).toEqual({
      events: [expect.objectContaining({ id: 'seed', title: 'Original', location: 'Desk' })],
    });
  });

  it('isolates committed operations from caller mutation and preserves optional fields', () => {
    const batch: ResolvedOp[] = [
      {
        op: 'add_note',
        id: 'note',
        title: 'Original note',
        body: 'Keep this body',
        start: '2026-07-18T09:00:00',
        emoji: '📝',
        reason: 'Keep this reason',
      },
    ];
    const sandbox = createSandbox(seed);
    sandbox.commit(batch);

    (batch[0] as Extract<ResolvedOp, { op: 'add_note' }>).title = 'Mutated note';
    batch.push(...add('late'));

    expect(sandbox.snapshot().events).toEqual([
      expect.objectContaining({
        id: 'note',
        title: 'Original note',
        body: 'Keep this body',
        emoji: '📝',
      }),
    ]);
    expect(sandbox.batches()).toEqual([[
      expect.objectContaining({
        id: 'note',
        title: 'Original note',
        body: 'Keep this body',
        emoji: '📝',
        reason: 'Keep this reason',
      }),
    ]]);
  });

  it('returns isolated snapshots, subscriber values, and batches', () => {
    const sandbox = createSandbox(seed);
    sandbox.commit(add('a'));

    const snapshot = sandbox.snapshot();
    const readableValue = get(sandbox);
    const batches = sandbox.batches();
    snapshot.events[0].title = 'snapshot mutation';
    readableValue.events[0].title = 'subscriber mutation';
    (batches[0][0] as Extract<ResolvedOp, { op: 'add_event' }>).title = 'batch mutation';
    batches.push(add('late'));

    expect(sandbox.snapshot().events).toEqual([
      expect.objectContaining({ id: 'a', title: 'a' }),
    ]);
    expect(sandbox.batches()).toEqual([[expect.objectContaining({ id: 'a', title: 'a' })]]);
  });

  it('reset clears history, restores the base, and clone-isolates a replacement seed', () => {
    const sandbox = createSandbox({
      events: [{ id: 'base', kind: 'note', title: 'Base', start: null, end: null }],
    });
    sandbox.commit(add('a'));
    sandbox.reset();

    expect(sandbox.snapshot().events.map((event) => event.id)).toEqual(['base']);
    expect(sandbox.batches()).toEqual([]);
    expect(sandbox.canUndo()).toBe(false);
    expect(sandbox.canRedo()).toBe(false);

    const replacement: SandboxState = {
      events: [{ id: 'replacement', kind: 'note', title: 'Replacement', start: null, end: null }],
    };
    sandbox.reset(replacement);
    replacement.events[0].title = 'Mutated replacement';

    expect(sandbox.snapshot().events).toEqual([
      expect.objectContaining({ id: 'replacement', title: 'Replacement' }),
    ]);
  });

  it('treats history boundaries and empty commits as no-ops', () => {
    const sandbox = createSandbox(seed);
    let emissions = 0;
    const unsubscribe = sandbox.subscribe(() => { emissions += 1; });

    sandbox.undo();
    sandbox.redo();
    sandbox.commit([]);
    expect(emissions).toBe(1);
    expect(sandbox.canUndo()).toBe(false);
    expect(sandbox.batches()).toEqual([]);

    sandbox.commit(add('a'));
    sandbox.undo();
    expect(sandbox.canRedo()).toBe(true);
    sandbox.commit([]);
    expect(sandbox.canRedo()).toBe(true);
    expect(emissions).toBe(3);

    unsubscribe();
  });

  it('emits once per state change and stops after unsubscribe', () => {
    const sandbox = createSandbox(seed);
    const emissions: string[][] = [];
    const unsubscribe = sandbox.subscribe((state) => {
      emissions.push(state.events.map((event) => event.id));
    });

    sandbox.commit(add('a'));
    sandbox.commit(add('b'));
    sandbox.undo();
    sandbox.redo();
    sandbox.reset();
    unsubscribe();
    sandbox.commit(add('after-unsubscribe'));

    expect(emissions).toEqual([
      [],
      ['a'],
      ['a', 'b'],
      ['a'],
      ['a', 'b'],
      [],
    ]);
  });
});

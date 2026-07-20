import { describe, it, expect } from 'vitest';
import { validateResolved } from './validate';
import type { ResolvedOp, SandboxState } from './types';

const empty: SandboxState = { events: [] };

describe('validateResolved', () => {
  it('flags end-before-start', () => {
    const ops: ResolvedOp[] = [
      { op: 'add_event', id: 'e1', title: 'X', start: '2026-07-18T10:00:00', end: '2026-07-18T09:00:00' },
    ];
    const conflicts = validateResolved(empty, ops);
    expect(conflicts.some((conflict) => conflict.kind === 'time_sanity')).toBe(true);
  });

  it('flags malformed timestamps instead of accepting them', () => {
    const ops: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'malformed',
        title: 'Malformed',
        start: 'not-a-local-timestamp',
        end: '2026-07-18T11:00:00',
      },
    ];

    expect(validateResolved(empty, ops)).toContainEqual(
      expect.objectContaining({ kind: 'time_sanity', opIndex: 0 }),
    );
  });

  it('flags impossible local dates and excludes them from overlap checks', () => {
    const ops: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'impossible',
        title: 'Impossible',
        start: '2026-02-30T10:00:00',
        end: '2026-02-30T11:00:00',
      },
      {
        op: 'add_event',
        id: 'valid',
        title: 'Valid',
        start: '2026-03-02T10:30:00',
        end: '2026-03-02T11:30:00',
      },
    ];

    const conflicts = validateResolved(empty, ops);

    expect(conflicts).toContainEqual(
      expect.objectContaining({ kind: 'time_sanity', opIndex: 0 }),
    );
    expect(conflicts.some((conflict) => conflict.kind === 'overlap')).toBe(false);
  });

  it('flags missing temporal values without throwing', () => {
    const ops = [
      {
        op: 'block_time',
        id: 'missing-start',
        title: 'Missing start',
        end: '2026-07-18T11:00:00',
      },
    ] as unknown as ResolvedOp[];

    expect(validateResolved(empty, ops)).toContainEqual(
      expect.objectContaining({ kind: 'time_sanity', opIndex: 0 }),
    );
  });

  it('flags an overlap created by the batch', () => {
    const ops: ResolvedOp[] = [
      { op: 'add_event', id: 'a', title: 'A', start: '2026-07-18T10:00:00', end: '2026-07-18T11:00:00' },
      { op: 'add_event', id: 'b', title: 'B', start: '2026-07-18T10:30:00', end: '2026-07-18T11:30:00' },
    ];
    const conflicts = validateResolved(empty, ops);
    expect(conflicts.some((conflict) => conflict.kind === 'overlap')).toBe(true);
  });

  it('passes a clean non-overlapping batch', () => {
    const ops: ResolvedOp[] = [
      { op: 'add_event', id: 'a', title: 'A', start: '2026-07-18T10:00:00', end: '2026-07-18T11:00:00' },
      { op: 'block_time', id: 'b', title: 'Deep work', start: '2026-07-18T11:00:00', end: '2026-07-18T12:00:00' },
      { op: 'add_note', id: 'n', title: 'note', start: '2026-07-18T10:30:00' },
    ];
    expect(validateResolved(empty, ops)).toHaveLength(0);
  });
});

import { describe, it, expect } from 'vitest';
import { resolveOps, resolveReference } from './resolve';
import type { SandboxState } from './types';
import type { RawOp } from './resolve';

function counter() {
  let n = 0;
  return () => `id${++n}`;
}

const day: SandboxState = {
  events: [
    { id: 'dean', kind: 'event', title: 'Meeting with Dean', start: '2026-07-18T11:00:00', end: '2026-07-18T11:30:00' },
    { id: 'lunch', kind: 'event', title: 'Lunch with wife and toddler', start: '2026-07-18T12:30:00', end: '2026-07-18T13:30:00', location: 'Osteria' },
    { id: 'brief', kind: 'event', title: 'Daily briefing', start: '2026-07-18T09:00:00', end: '2026-07-18T09:15:00' },
  ],
};

describe('resolveReference', () => {
  it('matches on token overlap', () => {
    const result = resolveReference(day, 'meeting with Dean');
    expect('event' in result && result.event.id).toBe('dean');
  });

  it('matches a partial reference', () => {
    const result = resolveReference(day, 'lunch');
    expect('event' in result && result.event.id).toBe('lunch');
  });

  it('errors when nothing matches', () => {
    const result = resolveReference(day, 'dentist');
    expect('error' in result).toBe(true);
  });

  it('errors when multiple events share the best token-overlap score', () => {
    const ambiguous: SandboxState = {
      events: [
        ...day.events,
        { id: 'team-review', kind: 'event', title: 'Team review', start: '2026-07-18T14:00:00', end: '2026-07-18T14:30:00' },
        { id: 'team-sync', kind: 'event', title: 'Team sync', start: '2026-07-18T15:00:00', end: '2026-07-18T15:30:00' },
      ],
    };

    expect(resolveReference(ambiguous, 'team')).toEqual({ error: '"team" is ambiguous' });
  });
});

describe('resolveOps', () => {
  it('move after an anchor keeps duration and applies buffer', () => {
    const ops: RawOp[] = [
      { op: 'move_event', target: 'Dean', anchor: { relation: 'after', ref: 'lunch', bufferMin: 15 } },
    ];
    const { resolved, errors } = resolveOps(day, ops, counter());
    expect(errors).toHaveLength(0);
    expect(resolved[0]).toMatchObject({ op: 'move_event', id: 'dean' });
    expect(resolved[0]).toMatchObject({ start: '2026-07-18T13:45:00', end: '2026-07-18T14:15:00' });
  });

  it('move before an anchor ends at anchor start minus buffer', () => {
    const ops: RawOp[] = [
      { op: 'move_event', target: 'Dean', anchor: { relation: 'before', ref: 'daily briefing' } },
    ];
    const { resolved } = resolveOps(day, ops, counter());
    expect(resolved[0]).toMatchObject({ start: '2026-07-18T08:30:00', end: '2026-07-18T09:00:00' });
  });

  it('move with absolute times passes them through', () => {
    const ops: RawOp[] = [
      { op: 'move_event', target: 'Dean', start: '2026-07-18T16:00:00', end: '2026-07-18T16:30:00' },
    ];
    const { resolved } = resolveOps(day, ops, counter());
    expect(resolved[0]).toMatchObject({ start: '2026-07-18T16:00:00', end: '2026-07-18T16:30:00' });
  });

  it('move with only a start preserves the target duration', () => {
    const ops: RawOp[] = [
      { op: 'move_event', target: 'Dean', start: '2026-07-18T16:00:00' },
    ];
    const { resolved, errors } = resolveOps(day, ops, counter());

    expect(errors).toHaveLength(0);
    expect(resolved[0]).toMatchObject({
      op: 'move_event',
      id: 'dean',
      start: '2026-07-18T16:00:00',
      end: '2026-07-18T16:30:00',
    });
  });

  it('applies a buffer when moving before an anchor', () => {
    const ops: RawOp[] = [
      { op: 'move_event', target: 'Dean', anchor: { relation: 'before', ref: 'daily briefing', bufferMin: 10 } },
    ];
    const { resolved, errors } = resolveOps(day, ops, counter());

    expect(errors).toHaveLength(0);
    expect(resolved[0]).toMatchObject({
      start: '2026-07-18T08:20:00',
      end: '2026-07-18T08:50:00',
    });
  });

  it('assigns ids to add_event and carries emoji + reason', () => {
    const ops: RawOp[] = [
      { op: 'add_event', title: 'Dentist', start: '2026-07-18T09:00:00', end: '2026-07-18T09:30:00', emoji: '🦷', reason: 'annual checkup' },
    ];
    const { resolved } = resolveOps(day, ops, counter());
    expect(resolved[0]).toMatchObject({ op: 'add_event', id: 'id1', title: 'Dentist', emoji: '🦷', reason: 'annual checkup' });
  });

  it('add_note anchored before an event computes the time', () => {
    const ops: RawOp[] = [
      { op: 'add_note', text: 'Call restaurant', anchor: { relation: 'before', ref: 'daily briefing' }, emoji: '📞' },
    ];
    const { resolved } = resolveOps(day, ops, counter());
    expect(resolved[0]).toMatchObject({ op: 'add_note', title: 'Call restaurant', start: '2026-07-18T09:00:00', emoji: '📞' });
  });

  it('add_note accepts an explicit time and resolves after references to their end', () => {
    const ops: RawOp[] = [
      { op: 'add_note', text: 'Explicit', anchor: { relation: 'at', time: '2026-07-18T08:15:00' } },
      { op: 'add_note', text: 'After lunch', anchor: { relation: 'after', ref: 'lunch' } },
    ];
    const { resolved, errors } = resolveOps(day, ops, counter());

    expect(errors).toHaveLength(0);
    expect(resolved).toMatchObject([
      { op: 'add_note', id: 'id1', start: '2026-07-18T08:15:00' },
      { op: 'add_note', id: 'id2', start: '2026-07-18T13:30:00' },
    ]);
  });

  it('reports missing anchor boundaries by index and preserves stable partial success', () => {
    const state: SandboxState = {
      events: [
        ...day.events,
        { id: 'unscheduled', kind: 'event', title: 'Unscheduled task', start: null, end: null },
        { id: 'open-ended', kind: 'event', title: 'Open ended task', start: '2026-07-18T17:00:00', end: null },
      ],
    };
    const original = structuredClone(state);
    const ops: RawOp[] = [
      { op: 'move_event', target: 'Dean', anchor: { relation: 'before', ref: 'unscheduled task' } },
      { op: 'move_event', target: 'Dean', anchor: { relation: 'after', ref: 'open ended task' } },
      { op: 'add_note', text: 'Before unscheduled', anchor: { relation: 'before', ref: 'unscheduled task' } },
      { op: 'add_note', text: 'After open ended', anchor: { relation: 'after', ref: 'open ended task' } },
      { op: 'add_event', title: 'Still resolves', start: '2026-07-18T18:00:00', end: '2026-07-18T18:30:00' },
    ];
    const { resolved, errors } = resolveOps(state, ops, counter());

    expect(errors.map(({ index, op }) => ({ index, op }))).toEqual([
      { index: 0, op: 'move_event' },
      { index: 1, op: 'move_event' },
      { index: 2, op: 'add_note' },
      { index: 3, op: 'add_note' },
    ]);
    expect(errors[0].message).toMatch(/start/i);
    expect(errors[1].message).toMatch(/end/i);
    expect(errors[2].message).toMatch(/start/i);
    expect(errors[3].message).toMatch(/end/i);
    expect(resolved).toEqual([
      {
        op: 'add_event',
        id: 'id1',
        title: 'Still resolves',
        start: '2026-07-18T18:00:00',
        end: '2026-07-18T18:30:00',
        location: undefined,
        emoji: undefined,
        reason: undefined,
      },
    ]);
    expect(state).toEqual(original);
  });

  it('reports an error (by index) for an unresolvable target and drops it', () => {
    const ops: RawOp[] = [{ op: 'delete_event', target: 'nonexistent thing' }];
    const { resolved, errors } = resolveOps(day, ops, counter());
    expect(resolved).toHaveLength(0);
    expect(errors[0]).toMatchObject({ index: 0, op: 'delete_event' });
  });
});

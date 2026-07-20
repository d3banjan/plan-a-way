import { describe, it, expect } from 'vitest';
import { applyOps } from './applyOps';
import type { SandboxState, ResolvedOp } from './types';

const empty: SandboxState = { events: [] };

describe('applyOps', () => {
  it('adds an event without mutating input', () => {
    const ops: ResolvedOp[] = [
      { op: 'add_event', id: 'e1', title: 'Dentist', start: '2026-07-18T09:00:00', end: '2026-07-18T09:30:00', emoji: '🦷' },
    ];
    const next = applyOps(empty, ops);
    expect(next.events).toHaveLength(1);
    expect(next.events[0]).toMatchObject({ id: 'e1', kind: 'event', title: 'Dentist', emoji: '🦷' });
    expect(empty.events).toHaveLength(0);
  });

  it('moves an event by id', () => {
    const start: SandboxState = { events: [{ id: 'e1', kind: 'event', title: 'Dean', start: '2026-07-18T11:00:00', end: '2026-07-18T11:30:00' }] };
    const next = applyOps(start, [{ op: 'move_event', id: 'e1', start: '2026-07-18T13:00:00', end: '2026-07-18T13:30:00' }]);
    expect(next.events[0].start).toBe('2026-07-18T13:00:00');
    expect(next.events[0].end).toBe('2026-07-18T13:30:00');
  });

  it('deletes an event by id', () => {
    const start: SandboxState = { events: [{ id: 'e1', kind: 'event', title: 'X', start: null, end: null }] };
    expect(applyOps(start, [{ op: 'delete_event', id: 'e1' }]).events).toHaveLength(0);
  });

  it('adds a block and a note', () => {
    const next = applyOps(empty, [
      { op: 'block_time', id: 'b1', title: 'Deep work', start: '2026-07-18T14:00:00', end: '2026-07-18T15:00:00', emoji: '💻' },
      { op: 'add_note', id: 'n1', title: 'Call restaurant', body: 'ask about high chairs', start: '2026-07-18T08:45:00', emoji: '📞' },
    ]);
    expect(next.events.find((e) => e.id === 'b1')?.kind).toBe('block');
    const note = next.events.find((e) => e.id === 'n1');
    expect(note?.kind).toBe('note');
    expect(note?.body).toBe('ask about high chairs');
    expect(note?.end).toBeNull();
  });

  it('ignores move/delete on unknown id (resolver guarantees existence)', () => {
    expect(applyOps(empty, [{ op: 'delete_event', id: 'nope' }]).events).toHaveLength(0);
  });
});

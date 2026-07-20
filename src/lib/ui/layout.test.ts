import { describe, expect, it } from 'vitest';
import { cardReasonsFromOps, cardsForDate, ghostFromOps, moveEventToSlot, toColumns, toHourBands } from './layout';
import type { CalEvent, ResolvedOp } from '../sandbox/types';

const events: CalEvent[] = [
  { id: 'a', kind: 'event', title: 'A', start: '2026-07-14T10:00:00', end: '2026-07-14T11:00:00' },
  { id: 'b', kind: 'event', title: 'B', start: '2026-07-16T10:00:00', end: '2026-07-16T11:00:00' },
];

describe('toColumns', () => {
  it('yields one column for the anchor date in day view', () => {
    const columns = toColumns(events, 'day', '2026-07-14');
    expect(columns).toHaveLength(1);
    expect(columns[0].events.map((event) => event.id)).toEqual(['a']);
  });

  it('yields Monday through Sunday and places events in week view', () => {
    const columns = toColumns(events, 'week', '2026-07-14');
    expect(columns).toHaveLength(7);
    expect(columns[0].date).toBe('2026-07-13');
    expect(columns.find((column) => column.date === '2026-07-14')?.events.map((event) => event.id)).toEqual(['a']);
    expect(columns.find((column) => column.date === '2026-07-16')?.events.map((event) => event.id)).toEqual(['b']);
  });

  it('sorts same-day events chronologically', () => {
    const columns = toColumns(
      [
        { id: 'late', kind: 'event', title: 'Later', start: '2026-07-14T15:00:00', end: '2026-07-14T16:00:00' },
        { id: 'early', kind: 'event', title: 'Earlier', start: '2026-07-14T08:00:00', end: '2026-07-14T08:30:00' },
      ],
      'day',
      '2026-07-14',
    );
    expect(columns[0].events.map((event) => event.id)).toEqual(['early', 'late']);
  });

  it('rejects an impossible week anchor instead of silently normalizing it', () => {
    expect(() => toColumns([], 'week', '2026-02-30')).toThrow(
      'Invalid calendar date',
    );
  });

  it('keeps Monday-Sunday dates stable across a daylight-saving boundary', () => {
    expect(
      toColumns([], 'week', '2026-03-29').map((column) => column.date),
    ).toEqual([
      '2026-03-23',
      '2026-03-24',
      '2026-03-25',
      '2026-03-26',
      '2026-03-27',
      '2026-03-28',
      '2026-03-29',
    ]);
  });
});

describe('ghostFromOps', () => {
  it('classifies additions, move destinations, and removals', () => {
    const ops: ResolvedOp[] = [
      { op: 'add_event', id: 'n', title: 'New', start: '2026-07-14T12:00:00', end: '2026-07-14T12:30:00' },
      { op: 'move_event', id: 'a', start: '2026-07-14T15:00:00', end: '2026-07-14T16:00:00' },
      { op: 'delete_event', id: 'b' },
    ];

    const ghost = ghostFromOps(ops);

    expect(ghost.added.map((event) => event.id)).toEqual(['n']);
    expect(ghost.movedTo.a).toEqual({ start: '2026-07-14T15:00:00', end: '2026-07-14T16:00:00' });
    expect(ghost.removed.has('b')).toBe(true);
  });

  it('turns blocks and notes into correctly typed added cards', () => {
    const ops: ResolvedOp[] = [
      { op: 'block_time', id: 'focus', title: 'Deep work', start: '2026-07-14T14:00:00', end: '2026-07-14T15:00:00', emoji: '🧠' },
      { op: 'add_note', id: 'note', title: 'Call ahead', body: 'Ask for a high chair', start: '2026-07-14T11:45:00', emoji: '☎️' },
    ];

    const ghost = ghostFromOps(ops);

    expect(ghost.added).toEqual([
      expect.objectContaining({ id: 'focus', kind: 'block' }),
      expect.objectContaining({ id: 'note', kind: 'note', end: null, body: 'Ask for a high chair' }),
    ]);
  });
});

describe('cardReasonsFromOps', () => {
  it('maps proposed reasons onto every full-size ghost card that presents the op', () => {
    const reasons = cardReasonsFromOps([
      { op: 'add_event', id: 'add', title: 'Add', start: '2026-07-14T12:00:00', end: '2026-07-14T12:30:00', reason: 'requested' },
      { op: 'move_event', id: 'move', start: '2026-07-14T15:00:00', end: '2026-07-14T16:00:00', reason: 'avoids a conflict' },
      { op: 'delete_event', id: 'delete', reason: 'no longer needed' },
    ]);

    expect(reasons).toEqual({
      'add-add': 'requested',
      'current-move': 'avoids a conflict',
      'move-move': 'avoids a conflict',
      'current-delete': 'no longer needed',
    });
  });
});

describe('cardsForDate', () => {
  it('composes current, moved, and added cards into chronological week columns', () => {
    const source: CalEvent[] = [
      { id: 'move-me', kind: 'event', title: 'Original', start: '2026-07-14T09:00:00', end: '2026-07-14T09:30:00' },
      { id: 'steady', kind: 'event', title: 'Steady', start: '2026-07-15T11:00:00', end: '2026-07-15T11:30:00' },
    ];
    const preview = ghostFromOps([
      { op: 'move_event', id: 'move-me', start: '2026-07-15T10:00:00', end: '2026-07-15T10:30:00' },
      { op: 'add_event', id: 'new', title: 'New', start: '2026-07-15T08:00:00', end: '2026-07-15T08:30:00' },
    ]);

    expect(cardsForDate('2026-07-14', source, preview)).toEqual([
      expect.objectContaining({ key: 'current-move-me', ghost: 'remove', event: expect.objectContaining({ id: 'move-me' }) }),
    ]);
    expect(cardsForDate('2026-07-15', source, preview)).toEqual([
      expect.objectContaining({ key: 'add-new', ghost: 'add', event: expect.objectContaining({ id: 'new' }) }),
      expect.objectContaining({ key: 'move-move-me', ghost: 'move', event: expect.objectContaining({ id: 'move-me', start: '2026-07-15T10:00:00' }) }),
      expect.objectContaining({ key: 'current-steady', ghost: null, event: expect.objectContaining({ id: 'steady' }) }),
    ]);
  });

  it('marks deleted cards as removals without inventing a destination', () => {
    const preview = ghostFromOps([{ op: 'delete_event', id: 'a' }]);

    expect(cardsForDate('2026-07-14', events, preview)).toEqual([
      expect.objectContaining({ key: 'current-a', ghost: 'remove' }),
    ]);
  });
});

describe('toHourBands', () => {
  it('groups each day into shared occupied hour rows and omits empty bands', () => {
    const dates = ['2026-07-14', '2026-07-15'];
    const cardsByDate = {
      '2026-07-14': cardsForDate(
        '2026-07-14',
        [
          { id: 'early', kind: 'event', title: 'Early', start: '2026-07-14T08:15:00', end: '2026-07-14T08:45:00' },
          { id: 'sync', kind: 'event', title: 'Sync', start: '2026-07-14T09:10:00', end: '2026-07-14T09:40:00' },
        ],
        null,
      ),
      '2026-07-15': cardsForDate(
        '2026-07-15',
        [
          { id: 'brief', kind: 'event', title: 'Brief', start: '2026-07-15T09:45:00', end: '2026-07-15T10:15:00' },
          { id: 'lunch', kind: 'event', title: 'Lunch', start: '2026-07-15T13:00:00', end: '2026-07-15T13:30:00' },
        ],
        null,
      ),
    };

    const bands = toHourBands(dates, cardsByDate);

    expect(bands.map((band) => band.hour)).toEqual([8, 9, 13]);
    expect(bands[1].cardsByDate['2026-07-14'].map((item) => item.event.id)).toEqual(['sync']);
    expect(bands[1].cardsByDate['2026-07-15'].map((item) => item.event.id)).toEqual(['brief']);
    expect(bands[2].cardsByDate['2026-07-14']).toEqual([]);
  });
});

describe('moveEventToSlot', () => {
  const dean: CalEvent = {
    id: 'dean',
    kind: 'event',
    title: 'meeting with Dean',
    start: '2026-07-18T11:15:00',
    end: '2026-07-18T11:45:00',
  };

  it('moves to the dropped day and hour, preserving minute-of-hour and duration', () => {
    const op = moveEventToSlot(dean, '2026-07-14', 9);
    expect(op).toEqual({
      op: 'move_event',
      id: 'dean',
      start: '2026-07-14T09:15:00',
      end: '2026-07-14T09:45:00',
    });
  });

  it('preserves a multi-hour duration across the drop', () => {
    const focus: CalEvent = {
      id: 'focus',
      kind: 'block',
      title: 'deep work',
      start: '2026-07-15T09:30:00',
      end: '2026-07-15T11:30:00',
    };
    const op = moveEventToSlot(focus, '2026-07-15', 14);
    expect(op).toMatchObject({ op: 'move_event', id: 'focus', start: '2026-07-15T14:30:00', end: '2026-07-15T16:30:00' });
  });

  it('defaults to a 30-minute duration when the source lacks an end', () => {
    const loose: CalEvent = { id: 'loose', kind: 'event', title: 'x', start: '2026-07-18T08:00:00', end: null };
    const op = moveEventToSlot(loose, '2026-07-18', 13);
    expect(op).toMatchObject({ start: '2026-07-18T13:00:00', end: '2026-07-18T13:30:00' });
  });

  it('crosses midnight correctly when a late event keeps its duration', () => {
    const late: CalEvent = { id: 'late', kind: 'event', title: 'x', start: '2026-07-18T23:40:00', end: '2026-07-19T00:40:00' };
    const op = moveEventToSlot(late, '2026-07-16', 23);
    expect(op).toMatchObject({ start: '2026-07-16T23:40:00', end: '2026-07-17T00:40:00' });
  });
});

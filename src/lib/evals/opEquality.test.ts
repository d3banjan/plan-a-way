import { describe, it, expect } from 'vitest';
import { expectedResolved, GOLDEN_CASES, type GoldenCase } from './goldenCases';
import { normalizeOp, opsEqual } from './opEquality';
import type { ResolvedOp, SandboxState } from '../sandbox/types';

describe('opsEqual', () => {
  it('is order-insensitive and ignores reason/emoji', () => {
    const first: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'x',
        title: 'A',
        start: '2026-07-18T10:00:00',
        end: '2026-07-18T11:00:00',
        emoji: '🅰️',
        reason: 'r1',
      },
      {
        op: 'block_time',
        id: 'y',
        title: 'Deep',
        start: '2026-07-18T14:00:00',
        end: '2026-07-18T15:00:00',
      },
    ];
    const second: ResolvedOp[] = [
      {
        op: 'block_time',
        id: 'y',
        title: 'Deep',
        start: '2026-07-18T14:00:00',
        end: '2026-07-18T15:00:00',
        reason: 'diff',
      },
      {
        op: 'add_event',
        id: 'x',
        title: 'A',
        start: '2026-07-18T10:00:00',
        end: '2026-07-18T11:00:00',
      },
    ];
    expect(opsEqual(first, second)).toBe(true);
  });

  it('detects a real difference in time', () => {
    const first: ResolvedOp[] = [
      {
        op: 'move_event',
        id: 'z',
        start: '2026-07-18T13:00:00',
        end: '2026-07-18T13:30:00',
      },
    ];
    const second: ResolvedOp[] = [
      {
        op: 'move_event',
        id: 'z',
        start: '2026-07-18T14:00:00',
        end: '2026-07-18T14:30:00',
      },
    ];
    expect(opsEqual(first, second)).toBe(false);
  });

  it('compares timestamps at epoch-minute granularity', () => {
    const first: ResolvedOp[] = [
      {
        op: 'block_time',
        id: 'generated-a',
        title: 'Deep work',
        start: '2026-07-18T10:00:01',
        end: '2026-07-18T11:00:59',
      },
    ];
    const sameMinutes: ResolvedOp[] = [
      {
        op: 'block_time',
        id: 'generated-b',
        title: 'Deep work',
        start: '2026-07-18T10:00:58',
        end: '2026-07-18T11:00:02',
      },
    ];
    const nextMinute: ResolvedOp[] = [
      {
        op: 'block_time',
        id: 'generated-c',
        title: 'Deep work',
        start: '2026-07-18T10:01:00',
        end: '2026-07-18T11:00:02',
      },
    ];

    expect(opsEqual(first, sameMinutes)).toBe(true);
    expect(opsEqual(first, nextMinute)).toBe(false);
  });

  it('rejects invalid timestamps instead of treating them as equal', () => {
    const invalid: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'generated-a',
        title: 'A',
        start: 'not-a-time',
        end: 'also-not-a-time',
      },
    ];

    expect(opsEqual(invalid, invalid)).toBe(false);
    expect(() => normalizeOp(invalid[0])).toThrow(/invalid timestamp/i);
  });

  it('rejects impossible calendar dates that Date would normalize', () => {
    const impossible: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'generated-a',
        title: 'A',
        start: '2026-02-30T10:00:00',
        end: '2026-02-30T11:00:00',
      },
    ];

    expect(opsEqual(impossible, impossible)).toBe(false);
    expect(() => normalizeOp(impossible[0])).toThrow(/invalid timestamp/i);
  });

  it('compares add-event locations while ignoring generated ids', () => {
    const first: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'generated-a',
        title: 'Lunch',
        start: '2026-07-18T12:00:00',
        end: '2026-07-18T13:00:00',
        location: 'Osteria',
      },
    ];
    const second: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'generated-b',
        title: 'Lunch',
        start: '2026-07-18T12:00:00',
        end: '2026-07-18T13:00:00',
        location: 'Home',
      },
    ];

    expect(opsEqual(first, second)).toBe(false);
    const sameLocation: ResolvedOp[] = [
      {
        op: 'add_event',
        id: 'generated-b',
        title: 'Lunch',
        start: '2026-07-18T12:00:00',
        end: '2026-07-18T13:00:00',
        location: 'Osteria',
      },
    ];
    expect(opsEqual(first, sameLocation)).toBe(true);
  });

  it('compares add-note bodies while ignoring generated ids', () => {
    const first: ResolvedOp[] = [
      {
        op: 'add_note',
        id: 'generated-a',
        title: 'Call restaurant',
        body: 'ask about high chairs',
        start: '2026-07-18T08:45:00',
      },
    ];
    const second: ResolvedOp[] = [
      {
        op: 'add_note',
        id: 'generated-b',
        title: 'Call restaurant',
        body: 'ask about vegan options',
        start: '2026-07-18T08:45:00',
      },
    ];

    expect(opsEqual(first, second)).toBe(false);
    const sameBody: ResolvedOp[] = [
      {
        op: 'add_note',
        id: 'generated-b',
        title: 'Call restaurant',
        body: 'ask about high chairs',
        start: '2026-07-18T08:45:00',
      },
    ];
    expect(opsEqual(first, sameBody)).toBe(true);
  });

  it('compares resolved entity ids for moves and deletes', () => {
    const first: ResolvedOp[] = [
      {
        op: 'move_event',
        id: 'dean',
        start: '2026-07-18T13:00:00',
        end: '2026-07-18T13:30:00',
      },
      { op: 'delete_event', id: 'lunch' },
    ];
    const wrongMove: ResolvedOp[] = [
      {
        op: 'move_event',
        id: 'weekly-review',
        start: '2026-07-18T13:00:00',
        end: '2026-07-18T13:30:00',
      },
      { op: 'delete_event', id: 'lunch' },
    ];
    const wrongDelete: ResolvedOp[] = [
      {
        op: 'move_event',
        id: 'dean',
        start: '2026-07-18T13:00:00',
        end: '2026-07-18T13:30:00',
      },
      { op: 'delete_event', id: 'briefing' },
    ];

    expect(opsEqual(first, wrongMove)).toBe(false);
    expect(opsEqual(first, wrongDelete)).toBe(false);
  });
});

describe('GOLDEN_CASES', () => {
  it('covers all ten journeys', () => {
    expect(GOLDEN_CASES).toHaveLength(10);
    expect(new Set(GOLDEN_CASES.map((testCase) => testCase.id)).size).toBe(10);
    expect(GOLDEN_CASES.every((testCase) => testCase.seedId === 'demo')).toBe(true);
    expect(GOLDEN_CASES.every((testCase) => testCase.expected.length > 0)).toBe(true);
  });

  it('gives J2 the full J1 response and correction context', () => {
    const j1 = GOLDEN_CASES.find((testCase) => testCase.id === 'j1-move-after-lunch')!;
    const j2 = GOLDEN_CASES.find((testCase) => testCase.id === 'j2-correction-buffer')!;

    expect(j2.messages).toEqual([
      { role: 'user', content: j1.transcript },
      { role: 'assistant', content: JSON.stringify({ ops: j1.expected }) },
      { role: 'user', content: j2.transcript },
    ]);
    expect(JSON.parse(j2.messages![1].content)).toEqual({ ops: j1.expected });
  });

  it('fails loudly when an expected reference cannot resolve', () => {
    const seed: SandboxState = {
      events: [
        {
          id: 'briefing',
          kind: 'event',
          title: 'Daily briefing',
          start: '2026-07-18T09:00:00',
          end: '2026-07-18T09:15:00',
        },
      ],
    };
    const testCase: GoldenCase = {
      id: 'broken-reference',
      seedId: 'demo',
      transcript: 'Delete lunch',
      expected: [
        {
          op: 'add_event',
          title: 'Valid predecessor',
          start: '2026-07-18T08:00:00',
          end: '2026-07-18T08:30:00',
        },
        { op: 'delete_event', target: 'lunch' },
      ],
    };

    expect(() => expectedResolved(seed, testCase)).toThrow(
      /Golden case "broken-reference".*#1 delete_event: no event matches "lunch"/i,
    );
  });
});

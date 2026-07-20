import { describe, expect, it } from 'vitest';
import { GOLDEN_CASES, expectedResolved } from '../evals/goldenCases';
import { buildSystemPrompt } from '../llm/prompt';
import { resolveReference } from '../sandbox/resolve';
import type { CalEvent, SandboxState } from '../sandbox/types';
import { validateResolved } from '../sandbox/validate';
import { demoSeed, SEED_DAY } from './demoSeed';

const LOCAL_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function localTimestampMs(value: string): number | null {
  const match = LOCAL_TIMESTAMP.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText = '0'] = match;
  const date = new Date(0);
  date.setUTCFullYear(Number(yearText), Number(monthText) - 1, Number(dayText));
  date.setUTCHours(Number(hourText), Number(minuteText), Number(secondText), 0);
  return date.getUTCFullYear() === Number(yearText) &&
    date.getUTCMonth() === Number(monthText) - 1 &&
    date.getUTCDate() === Number(dayText) &&
    date.getUTCHours() === Number(hourText) &&
    date.getUTCMinutes() === Number(minuteText) &&
    date.getUTCSeconds() === Number(secondText)
    ? date.getTime()
    : null;
}

function eventByTitle(state: SandboxState, title: string): CalEvent {
  const event = state.events.find((candidate) => candidate.title === title);
  if (!event) throw new Error(`missing seed event: ${title}`);
  return event;
}

function overlapsWindow(event: CalEvent, start: string, end: string): boolean {
  if (event.kind === 'note' || !event.start || !event.end) return false;
  return event.start < end && start < event.end;
}

describe('demoSeed', () => {
  it('keeps the fixed seed day and returns deep-independent state', () => {
    const first = demoSeed();
    const second = demoSeed();
    const originalTitle = second.events[0].title;

    first.events[0].title = 'mutated title';
    first.events.push({
      id: 'mutated',
      kind: 'note',
      title: 'mutated event',
      start: `${SEED_DAY}T18:00:00`,
      end: null,
    });

    expect(SEED_DAY).toBe('2026-07-18');
    expect(second.events[0].title).toBe(originalTitle);
    expect(second.events.some((event) => event.id === 'mutated')).toBe(false);
    expect(demoSeed()).toEqual(second);
    expect(demoSeed()).not.toBe(second);
    expect(demoSeed().events).not.toBe(second.events);
  });

  it('has unique ids and titles with valid non-overlapping local times', () => {
    const seed = demoSeed();
    const ids = seed.events.map((event) => event.id);
    const titles = seed.events.map((event) => event.title);

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
    expect(ids.every((id) => id.trim().length > 0)).toBe(true);
    expect(titles.every((title) => title.trim().length > 0)).toBe(true);

    for (const event of seed.events) {
      expect(event.start, event.id).not.toBeNull();
      expect(localTimestampMs(event.start!), `${event.id} start`).not.toBeNull();
      if (event.kind !== 'note') {
        expect(event.end, `${event.id} end`).not.toBeNull();
        expect(localTimestampMs(event.end!), `${event.id} end`).not.toBeNull();
        expect(localTimestampMs(event.end!)!, `${event.id} interval`).toBeGreaterThan(
          localTimestampMs(event.start!)!,
        );
      }
    }

    expect(validateResolved(seed, [])).toEqual([]);
  });

  it('preserves exact unambiguous anchors and marks family lunch off-site', () => {
    const seed = demoSeed();
    const anchors = [
      'daily briefing',
      'meeting with Dean',
      'lunch with wife and toddler',
      'weekly review',
    ];

    for (const anchor of anchors) {
      const resolved = resolveReference(seed, anchor);
      expect(resolved).toEqual({ event: eventByTitle(seed, anchor) });
    }
    expect(eventByTitle(seed, 'lunch with wife and toddler').location).toMatch(/off-site/i);
  });

  it('provides useful gaps across the seed day and following days', () => {
    const seed = demoSeed();
    const gaps = [
      ['2026-07-18T10:45:00', '2026-07-18T11:00:00'],
      ['2026-07-18T11:15:00', '2026-07-18T11:30:00'],
      ['2026-07-18T14:00:00', '2026-07-18T15:00:00'],
      ['2026-07-18T15:30:00', '2026-07-18T16:30:00'],
      ['2026-07-19T09:00:00', '2026-07-19T10:30:00'],
      ['2026-07-19T10:00:00', '2026-07-19T10:30:00'],
    ] as const;

    for (const [start, end] of gaps) {
      expect(seed.events.filter((event) => overlapsWindow(event, start, end)), `${start} gap`).toEqual(
        [],
      );
    }
    expect(new Set(seed.events.map((event) => event.start!.slice(0, 10)))).toEqual(
      new Set([
        '2026-07-13',
        '2026-07-14',
        '2026-07-15',
        '2026-07-16',
        '2026-07-17',
        '2026-07-18',
        '2026-07-19',
        '2026-07-20',
      ]),
    );
  });

  it('populates at least four events on every demo-week day (Mon Jul 13 – Sun Jul 19)', () => {
    const seed = demoSeed();
    const demoWeek = [
      '2026-07-13',
      '2026-07-14',
      '2026-07-15',
      '2026-07-16',
      '2026-07-17',
      '2026-07-18',
      '2026-07-19',
    ];

    for (const date of demoWeek) {
      const count = seed.events.filter((event) => event.start?.slice(0, 10) === date).length;
      expect(count, `${date} event count`).toBeGreaterThanOrEqual(4);
    }
  });

  it.each(GOLDEN_CASES)('$id resolves and validates independently', (testCase) => {
    const seed = demoSeed();
    const resolved = expectedResolved(seed, testCase);

    expect(resolved.length).toBe(testCase.expected.length);
    expect(validateResolved(seed, resolved)).toEqual([]);
  });

  it('keeps inbound and outbound travel buffers around off-site lunch', () => {
    const seed = demoSeed();
    const testCase = GOLDEN_CASES.find((candidate) => candidate.id === 'j7-travel-buffers')!;
    const resolved = expectedResolved(seed, testCase);

    expect(eventByTitle(seed, 'meeting with Dean').end).toBe('2026-07-18T11:15:00');
    expect(eventByTitle(seed, 'lunch with wife and toddler').start).toBe(
      '2026-07-18T11:30:00',
    );
    expect(eventByTitle(seed, 'lunch with wife and toddler').end).toBe(
      '2026-07-18T12:30:00',
    );
    expect(resolved).toMatchObject([
      { op: 'block_time', start: '2026-07-18T11:15:00', end: '2026-07-18T11:30:00' },
      { op: 'block_time', start: '2026-07-18T12:30:00', end: '2026-07-18T12:45:00' },
    ]);
    expect(resolved).toHaveLength(2);
    expect(validateResolved(seed, resolved)).toEqual([]);
  });

  it('keeps the canonical later-this-week wording', () => {
    const testCase = GOLDEN_CASES.find((candidate) => candidate.id === 'j8-rebalance')!;

    expect(testCase.transcript).toBe(
      "Today's too packed — push the non-urgent stuff to later this week.",
    );
  });

  it('moves the later-this-week weekly review to a conflict-free Sunday slot', () => {
    const testCase = GOLDEN_CASES.find((candidate) => candidate.id === 'j8-rebalance')!;
    const seed = demoSeed();

    expect(testCase.expected).toMatchObject([
      { op: 'move_event', start: '2026-07-19T10:00:00', end: '2026-07-19T10:30:00' },
    ]);
    expect(eventByTitle(seed, 'Sunday reset').start).toBe('2026-07-19T11:00:00');
    expect(validateResolved(seed, expectedResolved(seed, testCase))).toEqual([]);
  });

  it('grounds Dean as a home external meeting in provider-visible metadata', () => {
    const seed = demoSeed();
    const dean = eventByTitle(seed, 'meeting with Dean');
    const weeklyReview = eventByTitle(seed, 'weekly review');
    const prompt = buildSystemPrompt(seed);

    expect(dean.location).toMatch(/home.*external/i);
    expect(prompt).toMatch(/meeting with Dean[^\n]*@Home[^\n]*external/i);
    expect(weeklyReview.kind).toBe('event');
  });

  it('keeps both crowded-afternoon reference windows conflict-free', () => {
    const seed = demoSeed();
    for (const id of ['j3-block-deep-work', 'j6-errands']) {
      const testCase = GOLDEN_CASES.find((candidate) => candidate.id === id)!;
      expect(validateResolved(seed, expectedResolved(seed, testCase)), id).toEqual([]);
    }

    expect(eventByTitle(seed, 'afternoon admin').end).toBe('2026-07-18T15:30:00');
    expect(eventByTitle(seed, 'daycare pickup').start).toBe('2026-07-18T16:30:00');
  });
});

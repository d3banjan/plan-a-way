import { resolveOps, type RawOp } from '../sandbox/resolve';
import type { ResolvedOp, SandboxState } from '../sandbox/types';
import type { ChatMessage } from '../llm/types';

export interface GoldenCase {
  id: string;
  transcript: string;
  messages?: ChatMessage[];
  seedId: string;
  expected: RawOp[];
}

const J1_TRANSCRIPT = 'Move meeting with Dean after lunch with wife and toddler please.';
const J1_EXPECTED: RawOp[] = [
  {
    op: 'move_event',
    target: 'meeting with Dean',
    anchor: { relation: 'after', ref: 'lunch with wife and toddler' },
  },
];
const J2_TRANSCRIPT = "No that won't do — restaurant is a 15 min walk.";

export const GOLDEN_CASES: GoldenCase[] = [
  {
    id: 'j1-move-after-lunch',
    seedId: 'demo',
    transcript: J1_TRANSCRIPT,
    expected: J1_EXPECTED,
  },
  {
    id: 'j2-correction-buffer',
    seedId: 'demo',
    transcript: J2_TRANSCRIPT,
    messages: [
      { role: 'user', content: J1_TRANSCRIPT },
      { role: 'assistant', content: JSON.stringify({ ops: J1_EXPECTED }) },
      { role: 'user', content: J2_TRANSCRIPT },
    ],
    expected: [
      {
        op: 'move_event',
        target: 'meeting with Dean',
        anchor: {
          relation: 'after',
          ref: 'lunch with wife and toddler',
          bufferMin: 15,
        },
      },
    ],
  },
  {
    id: 'j3-block-deep-work',
    seedId: 'demo',
    transcript: 'Block off 2pm to 3pm for deep work.',
    expected: [
      {
        op: 'block_time',
        label: 'deep work',
        start: '2026-07-18T14:00:00',
        end: '2026-07-18T15:00:00',
      },
    ],
  },
  {
    id: 'j4-note-before-brief',
    seedId: 'demo',
    transcript:
      'Make a note to call the restaurant before I start the daily briefing to ask about high chairs.',
    expected: [
      {
        op: 'add_note',
        text: 'call the restaurant about high chairs',
        anchor: { relation: 'before', ref: 'daily briefing' },
      },
    ],
  },
  {
    id: 'j5-find-90',
    seedId: 'demo',
    transcript: 'Find me 90 minutes for deep work tomorrow before 3pm.',
    expected: [
      {
        op: 'block_time',
        label: 'deep work',
        start: '2026-07-19T09:00:00',
        end: '2026-07-19T10:30:00',
      },
    ],
  },
  {
    id: 'j6-errands',
    seedId: 'demo',
    transcript:
      "I've got three errands — pharmacy, post office, groceries — fit them this afternoon.",
    expected: [
      {
        op: 'block_time',
        label: 'errands: pharmacy, post office, groceries',
        start: '2026-07-18T15:30:00',
        end: '2026-07-18T16:30:00',
      },
    ],
  },
  {
    id: 'j7-travel-buffers',
    seedId: 'demo',
    transcript: 'Add 15-minute travel buffers around anything not at home.',
    expected: [
      {
        op: 'block_time',
        label: 'travel buffer',
        start: '2026-07-18T11:15:00',
        end: '2026-07-18T11:30:00',
      },
      {
        op: 'block_time',
        label: 'travel buffer',
        start: '2026-07-18T12:30:00',
        end: '2026-07-18T12:45:00',
      },
    ],
  },
  {
    id: 'j8-rebalance',
    seedId: 'demo',
    transcript: "Today's too packed — push the non-urgent stuff to later this week.",
    expected: [
      {
        op: 'move_event',
        target: 'weekly review',
        start: '2026-07-19T10:00:00',
        end: '2026-07-19T10:30:00',
      },
    ],
  },
  {
    id: 'j9-prep-blocks',
    seedId: 'demo',
    transcript: 'Give me 15 minutes of prep before every external meeting.',
    expected: [
      {
        op: 'block_time',
        label: 'prep: meeting with Dean',
        start: '2026-07-18T10:45:00',
        end: '2026-07-18T11:00:00',
      },
    ],
  },
  {
    id: 'j10-defrag',
    seedId: 'demo',
    transcript:
      'I have lots of little gaps — consolidate my meetings so I get one long free block.',
    expected: [
      {
        op: 'move_event',
        target: 'weekly review',
        anchor: { relation: 'after', ref: 'meeting with Dean' },
      },
    ],
  },
];

export function expectedResolved(seed: SandboxState, testCase: GoldenCase): ResolvedOp[] {
  let next = 0;
  const result = resolveOps(seed, testCase.expected, () => `exp${++next}`);
  if (result.errors.length > 0) {
    const details = result.errors
      .map((error) => `#${error.index} ${error.op}: ${error.message}`)
      .join('; ');
    throw new Error(`Golden case "${testCase.id}" failed to resolve expected ops: ${details}`);
  }
  return result.resolved;
}

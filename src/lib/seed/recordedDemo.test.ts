import { describe, expect, it } from 'vitest';
import { GOLDEN_CASES, expectedResolved } from '../evals/goldenCases';
import { opsEqual } from '../evals/opEquality';
import { applyOps } from '../sandbox/applyOps';
import { validateResolved } from '../sandbox/validate';
import { demoSeed } from './demoSeed';
import { DEMO_CHIPS, recordedDemo } from './recordedDemo';
import recordedDemoSource from './recordedDemo.ts?raw';

const REPLAY_CASE_IDS = [
  'j1-move-after-lunch',
  'j2-correction-buffer',
  'j3-block-deep-work',
] as const;

describe('recordedDemo', () => {
  it('returns deterministic ordered steps with nonnegative timing', () => {
    const first = recordedDemo();
    const second = recordedDemo();

    expect(first).toEqual(second);
    expect(first.map((step) => step.id)).toEqual(REPLAY_CASE_IDS);
    expect(first.every((step) => step.atMs >= 0)).toBe(true);
    expect(first.map((step) => step.atMs)).toEqual(
      [...first].map((step) => step.atMs).sort((left, right) => left - right),
    );
    expect(new Set(first.map((step) => step.id)).size).toBe(first.length);
    expect(first.every((step) => step.label.trim().length > 0)).toBe(true);
  });

  it('returns fresh step, message, and operation arrays on every call', () => {
    const first = recordedDemo();
    const second = recordedDemo();
    const originalMessage = second[0].messages[0].content;

    first[0].messages[0].content = 'mutated conversation';
    first[0].ops[0].reason = 'mutated operation';
    first[0].messages.push({ role: 'user', content: 'extra' });
    first[0].ops.push({ op: 'delete_event', id: 'mutated' });

    expect(second[0].messages[0].content).toBe(originalMessage);
    expect(second[0].messages).toHaveLength(2);
    expect(second[0].ops).toHaveLength(1);
    expect(recordedDemo()).toEqual(second);
    expect(recordedDemo()[0]).not.toBe(second[0]);
    expect(recordedDemo()[0].messages).not.toBe(second[0].messages);
    expect(recordedDemo()[0].ops).not.toBe(second[0].ops);
  });

  it('matches J1, J2, and J3 and validates each operation batch sequentially', () => {
    let state = demoSeed();

    for (const [index, step] of recordedDemo().entries()) {
      const testCase = GOLDEN_CASES.find((candidate) => candidate.id === REPLAY_CASE_IDS[index]);
      expect(testCase, step.id).toBeDefined();
      expect(step.id).toBe(testCase!.id);
      expect(opsEqual(step.ops, expectedResolved(state, testCase!)), step.id).toBe(true);
      expect(validateResolved(state, step.ops), step.id).toEqual([]);
      state = applyOps(state, step.ops);
    }
  });

  it('keeps correction messages incremental and attached to prior replay context', () => {
    const steps = recordedDemo();
    const conversation = steps.flatMap((step) => step.messages);
    const cases = REPLAY_CASE_IDS.map(
      (id) => GOLDEN_CASES.find((candidate) => candidate.id === id)!,
    );

    for (const [index, step] of steps.entries()) {
      expect(step.messages).toHaveLength(2);
      expect(step.messages[0]).toEqual({ role: 'user', content: cases[index].transcript });
      expect(step.messages[1].role).toBe('assistant');
      expect(step.messages[1].content.trim().length).toBeGreaterThan(0);
    }

    expect(conversation.slice(0, 3)).toEqual([
      { role: 'user', content: cases[0].transcript },
      steps[0].messages[1],
      { role: 'user', content: cases[1].transcript },
    ]);
    expect(conversation.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
  });

  it('contains no timer, DOM, provider, key, network, or storage behavior', () => {
    expect(recordedDemoSource).not.toMatch(
      /setTimeout|setInterval|document\.|window\.|provider|apiKey|credential|fetch\(|localStorage|sessionStorage|indexedDB/i,
    );
  });
});

describe('DEMO_CHIPS', () => {
  it('has exactly one accessible ID-based chip for every golden journey', () => {
    const chipIds = DEMO_CHIPS.map((chip) => chip.caseId);
    const goldenIds = GOLDEN_CASES.map((testCase) => testCase.id);

    expect(DEMO_CHIPS).toHaveLength(10);
    expect(new Set(chipIds).size).toBe(10);
    expect(new Set(chipIds)).toEqual(new Set(goldenIds));
    expect(DEMO_CHIPS.every((chip) => chip.label.trim().length > 0)).toBe(true);

    const deliberatelyReorderedCases = [...GOLDEN_CASES].reverse();
    for (const chip of DEMO_CHIPS) {
      expect(deliberatelyReorderedCases.find((testCase) => testCase.id === chip.caseId)?.id).toBe(
        chip.caseId,
      );
    }
  });

  it('keeps the rebalance chip on the locked later-this-week wording', () => {
    const chip = DEMO_CHIPS.find((candidate) => candidate.caseId === 'j8-rebalance');

    expect(chip?.label).toBe(
      "Today's too packed — push the non-urgent stuff to later this week.",
    );
  });
});

import { GOLDEN_CASES, expectedResolved } from '../evals/goldenCases';
import type { ChatMessage } from '../llm/types';
import { applyOps } from '../sandbox/applyOps';
import type { ResolvedOp, SandboxState } from '../sandbox/types';
import { demoSeed } from './demoSeed';

export interface DemoStep {
  id: string;
  atMs: number;
  label: string;
  messages: ChatMessage[];
  ops: ResolvedOp[];
}

export interface DemoChip {
  caseId: string;
  label: string;
}

interface StepSpec {
  caseId: string;
  atMs: number;
  label: string;
  reply: string;
}

const STEP_SPECS: readonly StepSpec[] = [
  {
    caseId: 'j1-move-after-lunch',
    atMs: 0,
    label: 'Move Dean after lunch',
    reply: 'Moved the meeting with Dean to 12:30 PM, right after lunch.',
  },
  {
    caseId: 'j2-correction-buffer',
    atMs: 2_400,
    label: 'Add the walking buffer',
    reply: 'Adjusted it to 12:45 PM, leaving 15 minutes for the walk.',
  },
  {
    caseId: 'j3-block-deep-work',
    atMs: 4_800,
    label: 'Block deep work',
    reply: 'Blocked 2:00–3:00 PM for deep work.',
  },
];

function caseById(caseId: string) {
  const testCase = GOLDEN_CASES.find((candidate) => candidate.id === caseId);
  if (!testCase) throw new Error(`missing golden case "${caseId}"`);
  return testCase;
}

function buildRecordedSteps(seed: SandboxState): DemoStep[] {
  let state = seed;
  return STEP_SPECS.map((spec) => {
    const testCase = caseById(spec.caseId);
    const ops = expectedResolved(state, testCase);
    const step: DemoStep = {
      id: testCase.id,
      atMs: spec.atMs,
      label: spec.label,
      messages: [
        { role: 'user', content: testCase.transcript },
        { role: 'assistant', content: spec.reply },
      ],
      ops,
    };
    state = applyOps(state, ops);
    return step;
  });
}

const RECORDED_STEPS = buildRecordedSteps(demoSeed());

export function recordedDemo(): DemoStep[] {
  return RECORDED_STEPS.map((step) => ({
    ...step,
    messages: step.messages.map((message) => ({ ...message })),
    ops: step.ops.map((op) => ({ ...op })),
  }));
}

export const DEMO_CHIPS: readonly DemoChip[] = Object.freeze(
  GOLDEN_CASES.map((testCase) =>
    Object.freeze({
      caseId: testCase.id,
      label: testCase.transcript,
    }),
  ),
);

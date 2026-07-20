import type { RawOp } from '../sandbox/resolve';
import type { SandboxState } from '../sandbox/types';

export interface FewShot {
  transcript: string;
  expected: RawOp[];
}

const RULES = `You are a calendar-planning assistant operating on a SANDBOX calendar.
You never touch a real calendar. You translate the user's request into a JSON object { "ops": [...] }
using ONLY these five operations:
- add_event: { op, title, start, end, location?, emoji?, reason? }
- move_event: { op, target, (start,end) OR anchor:{relation:'before'|'after', ref, bufferMin?}, reason? }
- delete_event: { op, target, reason? }
- block_time: { op, label, start, end, emoji?, reason? }
- add_note: { op, text, anchor:{relation:'before'|'after'|'at', ref? , time?}, emoji?, reason? }
Rules:
- Refer to existing events by a natural-language "target"/"ref" string; do not invent ids.
- Prefer relative anchors ("after lunch") over guessing absolute times when the user speaks relatively.
- Times are LOCAL wall-clock ISO like 2026-07-18T14:00:00 (no timezone suffix).
- Pick one fitting emoji for anything you create. Add a one-line reason for every op.
- Output ONLY the JSON object. No prose.`;

function serialize(state: SandboxState): string {
  if (state.events.length === 0) return '(empty)';

  return state.events
    .map(
      (event) =>
        `- ${event.emoji ?? ''} [${event.kind}] "${event.title}"${event.start ? ` ${event.start}${event.end ? `–${event.end}` : ''}` : ''}${event.location ? ` @${event.location}` : ''}`,
    )
    .join('\n');
}

export function buildSystemPrompt(
  state: SandboxState,
  opts: { fewShot?: FewShot[]; now?: string } = {},
): string {
  const now = opts.now ?? '2026-07-18T08:00:00';
  let prompt = `${RULES}\n\nCurrent date/time anchor: ${now}\n\nCurrent sandbox:\n${serialize(state)}`;

  if (opts.fewShot && opts.fewShot.length > 0) {
    prompt += '\n\nLearned examples (the user previously corrected you — follow these):';
    for (const example of opts.fewShot) {
      prompt += `\n\nExample — user said: "${example.transcript}"\nCorrect ops: ${JSON.stringify({ ops: example.expected })}`;
    }
  }

  return prompt;
}

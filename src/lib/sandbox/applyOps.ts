import type { CalEvent, ResolvedOp, SandboxState } from './types';

export function applyOps(state: SandboxState, ops: ResolvedOp[]): SandboxState {
  let events: CalEvent[] = state.events.map((event) => ({ ...event }));

  for (const op of ops) {
    switch (op.op) {
      case 'add_event':
        events.push({
          id: op.id,
          kind: 'event',
          title: op.title,
          start: op.start,
          end: op.end,
          location: op.location,
          emoji: op.emoji,
        });
        break;
      case 'block_time':
        events.push({
          id: op.id,
          kind: 'block',
          title: op.title,
          start: op.start,
          end: op.end,
          emoji: op.emoji,
        });
        break;
      case 'add_note':
        events.push({
          id: op.id,
          kind: 'note',
          title: op.title,
          start: op.start,
          end: null,
          body: op.body,
          emoji: op.emoji,
        });
        break;
      case 'move_event':
        events = events.map((event) =>
          event.id === op.id ? { ...event, start: op.start, end: op.end } : event,
        );
        break;
      case 'delete_event':
        events = events.filter((event) => event.id !== op.id);
        break;
    }
  }

  return { events };
}

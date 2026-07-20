export type ISODateTime = string;
export type EventKind = 'event' | 'block' | 'note';

export interface CalEvent {
  id: string;
  kind: EventKind;
  title: string;
  start: ISODateTime | null;
  end: ISODateTime | null;
  location?: string;
  emoji?: string;
  body?: string;
}

export interface SandboxState {
  events: CalEvent[];
}

export type ResolvedOp =
  | { op: 'add_event'; id: string; title: string; start: ISODateTime; end: ISODateTime; location?: string; emoji?: string; reason?: string }
  | { op: 'move_event'; id: string; start: ISODateTime; end: ISODateTime; reason?: string }
  | { op: 'delete_event'; id: string; reason?: string }
  | { op: 'block_time'; id: string; title: string; start: ISODateTime; end: ISODateTime; emoji?: string; reason?: string }
  | { op: 'add_note'; id: string; title: string; body?: string; start: ISODateTime; emoji?: string; reason?: string };

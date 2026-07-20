import { writable, type Readable } from 'svelte/store';
import { applyOps } from './applyOps';
import type { CalEvent, ResolvedOp, SandboxState } from './types';

export interface Sandbox extends Readable<SandboxState> {
  commit(ops: ResolvedOp[]): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  reset(seed?: SandboxState): void;
  snapshot(): SandboxState;
  batches(): ResolvedOp[][];
}

function cloneEvent(event: CalEvent): CalEvent {
  return { ...event };
}

function cloneState(state: SandboxState): SandboxState {
  return { events: state.events.map(cloneEvent) };
}

function cloneOp(op: ResolvedOp): ResolvedOp {
  return { ...op };
}

function cloneBatch(batch: ResolvedOp[]): ResolvedOp[] {
  return batch.map(cloneOp);
}

export function createSandbox(seed: SandboxState): Sandbox {
  let base = cloneState(seed);
  let log: ResolvedOp[][] = [];
  let cursor = 0;

  const derive = (): SandboxState =>
    log.slice(0, cursor).reduce(
      (state, batch) => applyOps(state, batch),
      cloneState(base),
    );
  const store = writable<SandboxState>(derive());
  const refresh = () => store.set(derive());

  return {
    subscribe(run, invalidate) {
      return store.subscribe((state) => run(cloneState(state)), invalidate);
    },
    commit(ops) {
      if (ops.length === 0) return;
      log = log.slice(0, cursor);
      log.push(cloneBatch(ops));
      cursor += 1;
      refresh();
    },
    undo() {
      if (cursor > 0) {
        cursor -= 1;
        refresh();
      }
    },
    redo() {
      if (cursor < log.length) {
        cursor += 1;
        refresh();
      }
    },
    canUndo() {
      return cursor > 0;
    },
    canRedo() {
      return cursor < log.length;
    },
    reset(newSeed) {
      if (newSeed !== undefined) base = cloneState(newSeed);
      log = [];
      cursor = 0;
      refresh();
    },
    snapshot() {
      return cloneState(derive());
    },
    batches() {
      return log.slice(0, cursor).map(cloneBatch);
    },
  };
}

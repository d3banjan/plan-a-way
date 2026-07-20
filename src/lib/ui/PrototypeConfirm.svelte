<script lang="ts">
  import type { ResolvedOp } from '../sandbox/types';

  export let open = false;
  export let ops: ResolvedOp[] = [];
  export let onCancel: () => void;
  export let onApprove: () => void;

  const label = (op: ResolvedOp): string => {
    switch (op.op) {
      case 'move_event': return 'Move scheduled event';
      case 'delete_event': return 'Remove event';
      case 'add_event': return op.title;
      case 'block_time': return op.title;
      case 'add_note': return op.title;
    }
  };

  const icon = (op: ResolvedOp): string => {
    if ('emoji' in op && op.emoji) return op.emoji;
    if (op.op === 'move_event') return '↗';
    if (op.op === 'delete_event') return '−';
    return '•';
  };

  const verb = (op: ResolvedOp): string => {
    if (op.op === 'move_event') return 'Move';
    if (op.op === 'delete_event') return 'Remove';
    return 'Add';
  };
</script>

{#if open}
  <div class="scrim" aria-hidden="true"></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
    <header>
      <div>
        <span class="eyebrow">Calendar preview</span>
        <h2 id="confirm-title">Review {ops.length} changes</h2>
      </div>
      <button type="button" class="close" onclick={onCancel} aria-label="Close preview">×</button>
    </header>

    <div class="diff-key" aria-label="diff legend">
      <span><i class="before"></i>Current</span>
      <span><i class="after"></i>Proposed</span>
    </div>

    <div class="changes">
      {#each ops as op, index (`${op.op}-${op.id}-${index}`)}
        <div class="change">
          <span class="icon" aria-hidden="true">{icon(op)}</span>
          <div>
            <span class="verb">{verb(op)}</span>
            <strong>{label(op)}</strong>
            {#if op.reason}<p>{op.reason}</p>{/if}
          </div>
        </div>
      {/each}
    </div>

    <div class="notice"><span>✓</span>No conflicts found</div>

    <footer>
      <button type="button" class="secondary" onclick={onCancel}>Keep current</button>
      <button type="button" class="primary" onclick={onApprove}>Approve preview <kbd>⌘↵</kbd></button>
    </footer>
  </div>
{/if}

<style>
  .scrim {
    position: absolute;
    z-index: 8;
    inset: 0;
    background: color-mix(in srgb, var(--bg) 42%, transparent);
    pointer-events: none;
  }

  .dialog {
    position: absolute;
    z-index: 10;
    right: 1.1rem;
    bottom: 1.1rem;
    width: min(370px, calc(100% - 2.2rem));
    overflow: hidden;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: var(--shadow-lg);
  }

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1rem 0.75rem;
  }

  .eyebrow {
    color: var(--accent);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  h2 {
    margin: 0.2rem 0 0;
    font-size: 1rem;
    font-weight: 670;
    letter-spacing: -0.015em;
  }

  .close {
    display: grid;
    width: 1.65rem;
    height: 1.65rem;
    place-items: center;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    font-size: 1.2rem;
  }

  .close:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .diff-key {
    display: flex;
    gap: 0.8rem;
    padding: 0 1rem 0.75rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-muted);
    font-size: 0.61rem;
  }

  .diff-key span {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .diff-key i {
    width: 0.55rem;
    height: 0.55rem;
    border: 1px dashed currentColor;
    border-radius: 2px;
  }

  .diff-key .before {
    background: var(--ghost-remove);
    color: var(--danger);
  }

  .diff-key .after {
    background: var(--ghost-add);
    color: var(--accent);
  }

  .changes {
    padding: 0.3rem 0.55rem;
  }

  .change {
    display: grid;
    grid-template-columns: 1.75rem 1fr;
    gap: 0.55rem;
    padding: 0.68rem 0.5rem;
    border-bottom: 1px solid var(--border);
  }

  .change:last-child {
    border-bottom: 0;
  }

  .icon {
    display: grid;
    width: 1.65rem;
    height: 1.65rem;
    place-items: center;
    border-radius: 5px;
    background: var(--surface);
    font-family: var(--font-emoji);
    font-size: 0.78rem;
  }

  .verb {
    display: block;
    margin-bottom: 0.05rem;
    color: var(--text-muted);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.055em;
    text-transform: uppercase;
  }

  .change strong {
    display: block;
    font-size: 0.76rem;
    font-weight: 630;
  }

  .change p {
    margin: 0.2rem 0 0;
    color: var(--text-muted);
    font-size: 0.66rem;
    line-height: 1.35;
  }

  .notice {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0.2rem 1rem 0.8rem;
    padding: 0.48rem 0.55rem;
    border-radius: 6px;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 0.64rem;
    font-weight: 620;
  }

  footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.75rem;
    border-top: 1px solid var(--border);
    background: var(--surface);
  }

  footer button {
    padding: 0.48rem 0.68rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.68rem;
    font-weight: 650;
  }

  .secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface-raised);
  }

  .primary {
    border: 1px solid var(--text);
    background: var(--text);
    color: var(--bg);
  }

  kbd {
    margin-left: 0.35rem;
    opacity: 0.65;
    font-family: var(--font-sans);
    font-size: 0.56rem;
  }

  @media (max-width: 850px) {
    .dialog {
      position: absolute;
      right: 0.55rem;
      bottom: 0.55rem;
      width: calc(100% - 1.1rem);
      max-height: calc(100% - 1.1rem);
      overflow-y: auto;
    }

    .scrim {
      position: absolute;
    }
  }
</style>

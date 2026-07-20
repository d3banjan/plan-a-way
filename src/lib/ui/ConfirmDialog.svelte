<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type { ResolvedOp } from '../sandbox/types';
  import type { Conflict } from '../sandbox/validate';

  export let ops: ResolvedOp[] = [];
  export let conflicts: Conflict[] = [];
  export let open = false;

  const dispatch = createEventDispatcher<{ apply: void; cancel: void }>();

  const time = (value: string): string => value.slice(11, 16);

  function summary(op: ResolvedOp): string {
    switch (op.op) {
      case 'add_event':
        return `Add “${op.title}” · ${time(op.start)}–${time(op.end)}`;
      case 'block_time':
        return `Block “${op.title}” · ${time(op.start)}–${time(op.end)}`;
      case 'add_note':
        return `Add note “${op.title}” · ${time(op.start)}`;
      case 'move_event':
        return `Move event · ${time(op.start)}–${time(op.end)}`;
      case 'delete_event':
        return 'Remove event';
    }
  }

  function icon(op: ResolvedOp): string {
    if ('emoji' in op && op.emoji) return op.emoji;
    if (op.op === 'move_event') return '↗';
    if (op.op === 'delete_event') return '−';
    return '•';
  }

  function focusOnMount(node: HTMLElement): void {
    node.focus();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!open || event.defaultPrevented) return;

    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      dispatch('apply');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      dispatch('cancel');
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if open}
  <div
    class="dialog"
    role="dialog"
    aria-modal="true"
    aria-label={`Review ${ops.length} changes`}
    tabindex="-1"
    use:focusOnMount
  >
    <header class="header">
      <span class="eyebrow">Calendar preview</span>
      <h2>Review {ops.length} changes</h2>
      <p>Nothing changes until you approve this preview.</p>
    </header>

    <div class="changes" aria-label="Proposed changes">
      {#each ops as op, index (`${op.op}-${op.id}-${index}`)}
        <article class="change">
          <span class="icon" aria-hidden="true">{icon(op)}</span>
          <div class="change-copy">
            <strong>{summary(op)}</strong>
            {#if op.reason}<p>{op.reason}</p>{/if}
          </div>
        </article>
      {/each}
    </div>

    {#if conflicts.length === 0}
      <div class="clean-state" role="status">
        <span aria-hidden="true">✓</span>
        <span>No conflicts found</span>
      </div>
    {:else}
      <div class="conflicts" aria-label="Scheduling conflicts">
        {#each conflicts as conflict, index (`${conflict.kind}-${index}`)}
          <div class="warning" role="alert">
            <span class="warning-icon" aria-hidden="true">⚠</span>
            <span><strong>Conflict:</strong> {conflict.message}</span>
          </div>
        {/each}
      </div>
    {/if}

    <footer class="actions">
      <button
        class="secondary"
        type="button"
        onclick={() => dispatch('cancel')}
      >Keep current (Esc)</button>
      <button
        class="primary"
        type="button"
        onclick={() => dispatch('apply')}
      >Approve preview (⌘↵)</button>
    </footer>
  </div>
{/if}

<style>
  .dialog {
    display: flex;
    width: min(100%, 34rem);
    max-height: min(100%, calc(100dvh - 2rem));
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: var(--shadow-lg);
  }

  .dialog:focus-visible {
    outline: 3px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .header {
    flex: 0 0 auto;
    padding: 1rem 1rem 0.8rem;
    border-bottom: 1px solid var(--border);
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
    color: var(--text);
    font-size: 1rem;
    font-weight: 670;
    letter-spacing: -0.015em;
  }

  .header p {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  .changes {
    min-height: 0;
    flex: 1 1 auto;
    padding: 0.3rem 0.55rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-color: var(--border-strong) transparent;
  }

  .change {
    display: grid;
    min-width: 0;
    grid-template-columns: 1.75rem minmax(0, 1fr);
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
    border-radius: var(--radius-sm);
    background: var(--surface);
    font-family: var(--font-emoji);
    font-size: 0.78rem;
  }

  .change-copy {
    min-width: 0;
  }

  .change strong {
    display: block;
    color: var(--text);
    font-size: 0.76rem;
    font-weight: 630;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .change p {
    margin: 0.2rem 0 0;
    color: var(--text-muted);
    font-size: 0.66rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .clean-state,
  .warning {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin-inline: 1rem;
    padding: 0.5rem 0.58rem;
    border-radius: var(--radius-sm);
    font-size: 0.66rem;
    font-weight: 620;
    line-height: 1.4;
  }

  .clean-state {
    flex: 0 0 auto;
    margin-block: 0.25rem 0.8rem;
    border: 1px solid var(--accent-border);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .conflicts {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 0.4rem;
    padding-block: 0.25rem 0.8rem;
  }

  .warning {
    border: 1px solid var(--danger);
    border-inline-start-width: 4px;
    background: var(--danger-soft);
    color: var(--danger);
  }

  .warning-icon {
    flex: 0 0 auto;
  }

  .actions {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.75rem;
    border-top: 1px solid var(--border);
    background: var(--surface);
  }

  .actions button {
    min-height: 2.15rem;
    flex: 0 1 auto;
    padding: 0.45rem 0.72rem;
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-size: 0.68rem;
    font-weight: 650;
  }

  .secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface-raised);
    color: var(--text-soft);
  }

  .primary {
    border: 1px solid var(--text);
    background: var(--text);
    color: var(--bg);
  }

  .secondary:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .primary:hover {
    opacity: 0.88;
  }

  @media (max-width: 520px) {
    .dialog {
      max-height: min(100%, calc(100dvh - 1rem));
    }

    .header {
      padding: 0.8rem 0.8rem 0.68rem;
    }

    .changes {
      padding-inline: 0.35rem;
    }

    .clean-state,
    .warning {
      margin-inline: 0.75rem;
    }

    .actions {
      align-items: stretch;
      flex-direction: column;
      padding: 0.65rem;
    }

    .actions button {
      width: 100%;
    }
  }
</style>

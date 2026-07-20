<script lang="ts">
  import type { CalEvent } from '../sandbox/types';

  export let event: CalEvent;
  export let ghost: 'add' | 'remove' | 'move' | null = null;

  const time = (value: string): string => value.slice(11, 16);
  const timeRange = (item: CalEvent): string => {
    if (!item.start) return '';
    return item.end ? `${time(item.start)}–${time(item.end)}` : time(item.start);
  };

  $: ghostLabel = ghost === 'remove' ? 'Before' : ghost === 'move' ? 'After' : ghost === 'add' ? 'New' : '';
  $: accessibleLabel = [event.title, timeRange(event), event.location, event.body, ghostLabel].filter(Boolean).join(', ');
</script>

<article
  class="card {event.kind} {ghost ? `ghost ${ghost}` : ''}"
  role="listitem"
  aria-label={accessibleLabel}
>
  <span class="emoji" aria-hidden="true">{event.emoji ?? (event.kind === 'note' ? '📝' : '•')}</span>
  <div class="content">
    <div class="title-row">
      <span class="title">{event.title}</span>
      {#if ghostLabel}<span class="diff-label">{ghostLabel}</span>{/if}
    </div>
    <div class="meta">
      <span>{timeRange(event)}</span>
      {#if event.location}<span class="location">{event.location}</span>{/if}
    </div>
    {#if event.body}<div class="note-body">{event.body}</div>{/if}
  </div>
</article>

<style>
  .card {
    position: relative;
    display: flex;
    height: auto;
    min-height: 34px;
    align-items: flex-start;
    gap: 0.45rem;
    overflow: visible;
    padding: 0.42rem 0.48rem;
    border: 1px solid var(--event-border);
    border-radius: var(--radius-sm);
    background: var(--event);
    box-shadow: var(--shadow-sm);
  }

  .card.block {
    border-color: var(--block-border);
    background: var(--block);
  }

  .card.note {
    border-color: var(--note-border);
    background: var(--note);
  }

  .emoji {
    flex: 0 0 auto;
    font-family: var(--font-emoji);
    font-size: 0.9rem;
    line-height: 1.25;
  }

  .content {
    flex: 1;
    min-width: 0;
  }

  .title-row {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    gap: 0.35rem;
  }

  .title {
    display: block;
    flex: 1;
    min-width: 0;
    color: var(--text);
    font-size: 0.76rem;
    font-weight: 620;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .meta {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-top: 0.08rem;
    color: var(--text-muted);
    font-size: 0.66rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .location::before {
    content: '·';
    margin-right: 0.3rem;
  }

  .note-body {
    margin-top: 0.18rem;
    color: var(--text-soft);
    font-size: 0.68rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
    white-space: pre-line;
  }

  .diff-label {
    flex: 0 0 auto;
    padding: 0.04rem 0.25rem;
    border: 1px solid currentColor;
    border-radius: 999px;
    color: var(--accent);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.35;
    text-transform: uppercase;
  }

  .ghost {
    border-style: dashed;
    box-shadow: none;
    pointer-events: none;
    user-select: none;
  }

  .ghost.add,
  .ghost.move {
    border-color: var(--accent);
    background: var(--ghost-add);
  }

  .ghost.remove {
    border-color: var(--danger);
    background: var(--ghost-remove);
    opacity: 0.56;
  }

  .ghost.remove .title {
    text-decoration: line-through;
    text-decoration-thickness: 1px;
  }

  .ghost.remove .diff-label {
    color: var(--danger);
  }

  @media (min-width: 1320px) {
    .card {
      padding: 0.45rem 0.52rem;
    }

    .title {
      font-size: 0.79rem;
    }
  }
</style>

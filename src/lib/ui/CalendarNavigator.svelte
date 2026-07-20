<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import {
    calendarNavigationDelta,
    calendarPeriodLabel,
    shiftCalendarDate,
  } from '../calendar/date';

  export let anchorDate: string;
  export let view: 'day' | 'week';
  export let today: string;
  export let disabled = false;

  const dispatch = createEventDispatcher<{ change: string }>();

  $: periodLabel = calendarPeriodLabel(anchorDate, view);

  function move(direction: -1 | 1): void {
    if (disabled) return;

    dispatch(
      'change',
      shiftCalendarDate(
        anchorDate,
        calendarNavigationDelta(view, direction),
      ),
    );
  }

  function moveToToday(): void {
    if (disabled) return;

    dispatch('change', today);
  }
</script>

<div class="calendar-navigator" role="group" aria-label="Calendar navigation">
  <span class="period-label" aria-live="polite" aria-atomic="true">
    {periodLabel}
  </span>

  <div class="controls">
    <button
      type="button"
      aria-label={`Previous ${view}`}
      {disabled}
      onclick={() => move(-1)}
    >Previous</button>
    <button type="button" {disabled} onclick={moveToToday}>Today</button>
    <button
      type="button"
      aria-label={`Next ${view}`}
      {disabled}
      onclick={() => move(1)}
    >Next</button>
  </div>
</div>

<style>
  .calendar-navigator {
    display: flex;
    min-width: 0;
    align-items: center;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.55rem;
    padding: 0.62rem 0.72rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-raised);
    color: var(--text-muted);
  }

  .period-label {
    min-width: 0;
    flex: 1 1 auto;
    color: var(--text);
    font-size: 0.78rem;
    font-weight: 650;
  }

  .controls {
    display: flex;
    min-width: 0;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.15rem;
    padding: 0.18rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-raised);
  }

  button {
    min-height: 1.85rem;
    padding: 0.3rem 0.58rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-soft);
    cursor: pointer;
    font-size: 0.66rem;
    font-weight: 630;
  }

  button:hover:not(:disabled) {
    border-color: var(--border-strong);
    background: var(--surface-hover);
    color: var(--text);
  }

  button:focus-visible {
    outline: 3px solid var(--focus-ring);
    outline-offset: 1px;
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
</style>

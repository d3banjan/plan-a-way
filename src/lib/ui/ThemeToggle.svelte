<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type { ThemePreference } from './theme';

  export let theme: ThemePreference;

  const dispatch = createEventDispatcher<{ change: ThemePreference }>();
  const options: ThemePreference[] = ['system', 'light', 'dark'];

  function select(next: ThemePreference): void {
    dispatch('change', next);
  }
</script>

<div class="theme-toggle" role="group" aria-label="Theme preference">
  {#each options as option}
    <button
      type="button"
      aria-pressed={theme === option}
      onclick={() => select(option)}
    >{option[0].toUpperCase() + option.slice(1)}</button>
  {/each}
</div>

<style>
  .theme-toggle {
    display: inline-grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.15rem;
    padding: 0.18rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }

  button {
    min-height: 1.8rem;
    padding: 0.25rem 0.55rem;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    font-size: 0.68rem;
    font-weight: 620;
  }

  button:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  button[aria-pressed='true'] {
    background: var(--surface-raised);
    color: var(--text);
    box-shadow: var(--shadow-sm);
  }

  button:focus-visible {
    outline: 3px solid var(--focus-ring);
    outline-offset: 1px;
  }
</style>

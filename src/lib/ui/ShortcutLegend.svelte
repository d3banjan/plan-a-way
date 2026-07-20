<script lang="ts">
  const shortcuts: [string, string][] = [
    ['Enter', 'send'],
    ['Ctrl/⌘ Enter', 'apply'],
    ['Ctrl/⌘ Z', 'undo calendar'],
    ['Ctrl/⌘ ⇧ Z', 'redo calendar'],
    ['Esc', 'skip demo'],
    ['E', 'evals'],
  ];
</script>

<footer class="legend" aria-label="Keyboard shortcuts">
  <span class="label">Shortcuts</span>
  <div class="items">
    {#each shortcuts as [key, label]}
      <span class="item"><kbd>{key}</kbd><span>{label}</span></span>
    {/each}
  </div>
  <span class="privacy"><span class="dot"></span> Runs in your browser</span>
</footer>

<style>
  .legend {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 1rem;
    padding: 0.42rem 0.8rem;
    border-top: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
    font-size: 0.65rem;
  }

  .label {
    color: var(--text-soft);
    font-weight: 650;
  }

  .items {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.8rem;
  }

  .item {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    white-space: nowrap;
  }

  kbd {
    min-width: 1.3rem;
    padding: 0.08rem 0.28rem;
    border: 1px solid var(--border-strong);
    border-bottom-width: 2px;
    border-radius: 4px;
    background: var(--surface-raised);
    color: var(--text-soft);
    font-family: var(--font-sans);
    font-size: 0.6rem;
    text-align: center;
  }

  .privacy {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
  }

  .dot {
    width: 0.38rem;
    height: 0.38rem;
    border-radius: 999px;
    background: var(--accent);
  }

  @media (max-width: 850px) {
    .legend {
      display: none;
    }
  }
</style>

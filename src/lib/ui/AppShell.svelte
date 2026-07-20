<script lang="ts">
  import ShortcutLegend from './ShortcutLegend.svelte';
</script>

<div class="app-shell">
  <main class="workspace">
    <section class="pane calendar" aria-label="Calendar workspace">
      <slot name="calendar"></slot>
    </section>
    <aside class="pane chat" aria-label="Planning chat">
      <slot name="chat"></slot>
    </aside>
  </main>
  <ShortcutLegend />
</div>

<style>
  .app-shell {
    display: flex;
    width: 100%;
    height: 100dvh;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    overflow: hidden;
    background: var(--bg);
  }

  .workspace {
    display: grid;
    min-width: 0;
    min-height: 0;
    flex: 1 1 auto;
    grid-template-areas: "chat calendar";
    grid-template-columns: minmax(min(22rem, 38vw), 0.42fr) minmax(0, 1fr);
  }

  .pane {
    min-width: 0;
    min-height: 0;
    overflow: auto;
  }

  .calendar {
    grid-area: calendar;
    background: var(--bg);
  }

  .chat {
    grid-area: chat;
    border-right: 1px solid var(--border);
    background: var(--surface);
  }

  @media (max-width: 850px) {
    .workspace {
      grid-template-areas:
        "calendar"
        "chat";
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) clamp(14rem, 40dvh, 23rem);
    }

    .chat {
      border-top: 1px solid var(--border);
      border-right: 0;
    }
  }
</style>

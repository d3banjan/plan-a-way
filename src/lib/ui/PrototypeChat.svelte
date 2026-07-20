<script lang="ts">
  export let onPreview: () => void;
  export let previewOpen = false;

  const prompts = [
    'Move Dean after lunch',
    'Find 90 min for focus',
    'Add travel buffers',
  ];

  let draft = 'Move meeting with Dean after lunch — the restaurant is a 15 min walk.';

  function choosePrompt(prompt: string): void {
    draft = prompt;
  }

  function submit(): void {
    if (draft.trim()) onPreview();
  }
</script>

<div class="chat-shell">
  <header class="workspace-head">
    <div class="mark" aria-hidden="true">P</div>
    <div>
      <strong>Plan a way</strong>
      <span>Personal sandbox</span>
    </div>
    <button class="more" type="button" aria-label="More options">•••</button>
  </header>

  <div class="conversation" aria-label="prototype conversation">
    <div class="date-rule"><span>Friday · 17 July</span></div>

    <div class="message assistant">
      <span class="avatar" aria-hidden="true">✦</span>
      <div>
        <p>Good morning. What would make today feel lighter?</p>
        <time>09:02</time>
      </div>
    </div>

    <div class="message user">
      <div>
        <p>Move meeting with Dean after lunch — the restaurant is a 15 min walk.</p>
        <time>09:03</time>
      </div>
    </div>

    <div class="message assistant result">
      <span class="avatar" aria-hidden="true">✦</span>
      <div>
        <p>I found three changes. They’re waiting on the calendar for your review.</p>
        <button type="button" onclick={onPreview}>{previewOpen ? 'Reviewing changes' : 'Review changes'} <span>→</span></button>
      </div>
    </div>
  </div>

  <div class="composer-area">
    <div class="suggestions" aria-label="demo prompts">
      {#each prompts as prompt}
        <button type="button" onclick={() => choosePrompt(prompt)}>{prompt}</button>
      {/each}
    </div>

    <form class="composer" onsubmit={(event) => { event.preventDefault(); submit(); }}>
      <textarea bind:value={draft} aria-label="Planning request" rows="3"></textarea>
      <div class="composer-actions">
        <span><i></i> Recorded demo · nothing is sent</span>
        <button class="send" type="submit" aria-label="Preview request">↑</button>
      </div>
    </form>
  </div>
</div>

<style>
  .chat-shell {
    display: flex;
    height: 100%;
    min-height: 0;
    flex-direction: column;
  }

  .workspace-head {
    display: flex;
    height: 58px;
    flex: 0 0 auto;
    align-items: center;
    gap: 0.62rem;
    padding: 0 0.85rem;
    border-bottom: 1px solid var(--border);
  }

  .mark {
    display: grid;
    width: 1.8rem;
    height: 1.8rem;
    place-items: center;
    border-radius: 6px;
    background: var(--text);
    color: var(--bg);
    font-family: var(--font-sans);
    font-size: 1rem;
    font-weight: 700;
  }

  .workspace-head div:nth-child(2) {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
  }

  .workspace-head strong {
    font-size: 0.82rem;
    font-weight: 650;
  }

  .workspace-head span {
    color: var(--text-muted);
    font-size: 0.64rem;
  }

  .more {
    padding: 0.3rem;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    letter-spacing: 0.1em;
  }

  .conversation {
    min-height: 0;
    flex: 1;
    padding: 1rem 1rem 0.75rem;
    overflow-y: auto;
  }

  .date-rule {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0.2rem 0 1.25rem;
    color: var(--text-muted);
    font-size: 0.61rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .date-rule::before,
  .date-rule::after {
    height: 1px;
    flex: 1;
    background: var(--border);
    content: '';
  }

  .message {
    display: flex;
    gap: 0.55rem;
    margin-bottom: 1rem;
  }

  .message p {
    margin: 0;
    color: var(--text-soft);
    font-size: 0.81rem;
    line-height: 1.5;
  }

  .message time {
    display: block;
    margin-top: 0.24rem;
    color: var(--text-muted);
    font-size: 0.58rem;
  }

  .avatar {
    display: grid;
    width: 1.35rem;
    height: 1.35rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--accent-border);
    border-radius: 5px;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 0.7rem;
  }

  .message.user {
    justify-content: flex-end;
    padding-left: 2.2rem;
  }

  .message.user > div {
    padding: 0.6rem 0.72rem;
    border-radius: 9px 9px 2px 9px;
    background: var(--surface-strong);
  }

  .message.user p {
    color: var(--text);
  }

  .result button {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    margin-top: 0.6rem;
    padding: 0.32rem 0;
    border: 0;
    background: transparent;
    color: var(--accent);
    cursor: pointer;
    font-size: 0.72rem;
    font-weight: 650;
  }

  .result button:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .composer-area {
    flex: 0 0 auto;
    padding: 0.7rem 0.78rem 0.8rem;
  }

  .suggestions {
    display: flex;
    gap: 0.35rem;
    margin-bottom: 0.5rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .suggestions button {
    flex: 0 0 auto;
    padding: 0.3rem 0.48rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-raised);
    color: var(--text-muted);
    cursor: pointer;
    font-size: 0.61rem;
  }

  .suggestions button:hover {
    border-color: var(--border-strong);
    background: var(--surface-hover);
    color: var(--text-soft);
  }

  .composer {
    padding: 0.62rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: var(--shadow-sm);
  }

  textarea {
    display: block;
    width: 100%;
    resize: none;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font-size: 0.77rem;
    line-height: 1.45;
  }

  .composer-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.45rem;
  }

  .composer-actions > span {
    display: inline-flex;
    align-items: center;
    gap: 0.34rem;
    color: var(--text-muted);
    font-size: 0.58rem;
  }

  .composer-actions i {
    width: 0.35rem;
    height: 0.35rem;
    border-radius: 999px;
    background: var(--accent);
  }

  .send {
    display: grid;
    width: 1.65rem;
    height: 1.65rem;
    place-items: center;
    border: 0;
    border-radius: 6px;
    background: var(--text);
    color: var(--bg);
    cursor: pointer;
    font-size: 0.95rem;
  }

  @media (max-width: 850px) {
    .conversation {
      max-height: 300px;
    }

    .message {
      margin-bottom: 0.75rem;
    }
  }
</style>

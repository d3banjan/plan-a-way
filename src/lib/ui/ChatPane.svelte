<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type { ChatMessage } from '../llm/types';

  export let messages: ChatMessage[] = [];
  export let disabled = false;
  export let listening = false;
  export let voiceStatus = '';

  let draft = '';

  const dispatch = createEventDispatcher<{
    send: string;
    dislike: { index: number };
    mic: void;
  }>();

  function send(): void {
    const text = draft.trim();
    if (disabled || !text) return;

    dispatch('send', text);
    draft = '';
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    send();
  }

  function onComposerKeydown(event: KeyboardEvent): void {
    if (
      disabled
      || event.key !== 'Enter'
      || event.shiftKey
      || event.isComposing
    ) return;

    event.preventDefault();
    send();
  }

  function requestMic(): void {
    if (!disabled) dispatch('mic');
  }
</script>

<section class="chat" aria-label="Planner chat" aria-busy={disabled}>
  <div class="transcript" role="log" aria-label="Conversation" aria-live="polite">
    {#if messages.length === 0}
      <slot name="empty">
        <div class="empty-state">
          <span class="avatar" aria-hidden="true">✦</span>
          <p>What would make today feel lighter?</p>
        </div>
      </slot>
    {:else}
      {#each messages as message, index (index)}
        <article class="message {message.role}">
          {#if message.role === 'assistant'}
            <span class="avatar" aria-hidden="true">✦</span>
          {/if}
          <div class="message-body">
            <p>{message.content}</p>
            {#if message.role === 'assistant'}
              <button
                class="dislike"
                type="button"
                aria-label="dislike this result"
                onclick={() => dispatch('dislike', { index })}
              >
                <span aria-hidden="true">↓</span>
              </button>
            {/if}
          </div>
        </article>
      {/each}
    {/if}
  </div>

  <div class="composer-dock">
    <form class="composer" onsubmit={submit}>
      <textarea
        bind:value={draft}
        onkeydown={onComposerKeydown}
        {disabled}
        rows="2"
        placeholder="Tell me how to rearrange your day…"
        aria-label="Planning request"
      ></textarea>
      <div class="composer-actions">
        <span>Sandbox only · nothing applies without review</span>
        <div class="buttons">
          <button
            class="mic"
            type="button"
            aria-label={listening ? 'Stop voice input' : 'Voice input'}
            aria-pressed={listening}
            onclick={requestMic}
            {disabled}
          >
            <span aria-hidden="true">◉</span>
          </button>
          <button
            class="send"
            type="submit"
            aria-label="Send message"
            {disabled}
          >
            Send
          </button>
        </div>
      </div>
    </form>
    {#if voiceStatus}
      <p class="voice-status" role="status" aria-label="Voice status">{voiceStatus}</p>
    {/if}
  </div>
</section>

<style>
  .chat {
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    max-height: 100dvh;
    flex-direction: column;
    overflow: hidden;
    background: var(--surface);
  }

  .transcript {
    display: flex;
    min-height: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 0.9rem;
    padding: 1rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-color: var(--border-strong) transparent;
    scrollbar-gutter: stable;
  }

  .empty-state {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    color: var(--text-soft);
  }

  .empty-state p {
    margin: 0;
    font-size: 0.81rem;
    line-height: 1.5;
  }

  .message {
    display: flex;
    max-width: min(92%, 34rem);
    align-items: flex-start;
    gap: 0.55rem;
  }

  .message.user {
    align-self: flex-end;
  }

  .message-body {
    min-width: 0;
  }

  .message p {
    margin: 0;
    color: var(--text-soft);
    font-size: 0.81rem;
    line-height: 1.5;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .message.user .message-body {
    padding: 0.58rem 0.7rem;
    border-radius: var(--radius) var(--radius) var(--radius-sm) var(--radius);
    background: var(--surface-strong);
  }

  .message.user p {
    color: var(--text);
  }

  .avatar {
    display: grid;
    width: 1.35rem;
    height: 1.35rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 0.7rem;
  }

  .dislike {
    width: 1.5rem;
    height: 1.5rem;
    margin-top: 0.2rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    font-size: 0.85rem;
    line-height: 1;
    opacity: 0.68;
  }

  .dislike:hover {
    background: var(--surface-hover);
    color: var(--text);
    opacity: 1;
  }

  .composer-dock {
    position: sticky;
    inset-block-end: 0;
    z-index: 1;
    flex: 0 0 auto;
    padding: 0.7rem 0.78rem max(0.78rem, env(safe-area-inset-bottom));
    border-top: 1px solid var(--border);
    background: var(--surface);
  }

  .composer {
    padding: 0.62rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: var(--shadow-sm);
  }

  .voice-status {
    margin: 0.38rem 0 0;
    color: var(--text-muted);
    font-size: 0.62rem;
    line-height: 1.35;
  }

  .composer:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--focus-ring), var(--shadow-sm);
  }

  textarea {
    display: block;
    field-sizing: content;
    width: 100%;
    min-height: 2.8rem;
    max-height: min(9rem, 25dvh);
    resize: none;
    overflow-y: auto;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 0.77rem;
    line-height: 1.45;
  }

  textarea::placeholder {
    color: var(--text-muted);
  }

  textarea:disabled {
    cursor: wait;
    opacity: 0.62;
  }

  .composer-actions,
  .buttons {
    display: flex;
    align-items: center;
  }

  .composer-actions {
    justify-content: space-between;
    gap: 0.6rem;
    margin-top: 0.45rem;
  }

  .composer-actions > span {
    min-width: 0;
    color: var(--text-muted);
    font-size: 0.58rem;
    line-height: 1.3;
  }

  .buttons {
    flex: 0 0 auto;
    gap: 0.35rem;
  }

  .mic,
  .send {
    height: 1.75rem;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .mic {
    width: 1.75rem;
    padding: 0;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
    font-size: 0.64rem;
  }

  .send {
    padding: 0 0.72rem;
    border: 0;
    background: var(--text);
    color: var(--bg);
    font-size: 0.68rem;
    font-weight: 680;
  }

  .mic:disabled,
  .send:disabled {
    cursor: wait;
    opacity: 0.45;
  }

  @media (max-width: 640px) {
    .chat {
      height: min(100%, 100dvh);
    }

    .transcript {
      padding: 0.8rem;
    }

    .composer-dock {
      padding-inline: 0.65rem;
    }

    .message {
      max-width: 94%;
    }
  }
</style>

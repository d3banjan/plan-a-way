// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { createEvent, fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import ChatPane from './ChatPane.svelte';
import chatPaneSource from './ChatPane.svelte?raw';

describe('ChatPane', () => {
  it('sends trimmed text on Enter and clears the draft', async () => {
    const sent: string[] = [];
    const { getByRole } = render(ChatPane, {
      props: { messages: [] },
      events: {
        send: (event: CustomEvent<string>) => sent.push(event.detail),
      },
    });
    const textbox = getByRole('textbox', { name: 'Planning request' });

    await fireEvent.input(textbox, { target: { value: '  block 2–3pm  ' } });
    await fireEvent.keyDown(textbox, { key: 'Enter' });

    expect(sent).toEqual(['block 2–3pm']);
    expect(textbox).toHaveValue('');
  });

  it('sends trimmed text when the composer is submitted', async () => {
    const sent: string[] = [];
    const { getByRole } = render(ChatPane, {
      props: { messages: [] },
      events: {
        send: (event: CustomEvent<string>) => sent.push(event.detail),
      },
    });
    const textbox = getByRole('textbox', { name: 'Planning request' });

    await fireEvent.input(textbox, { target: { value: '  move lunch  ' } });
    await fireEvent.click(getByRole('button', { name: 'Send message' }));

    expect(sent).toEqual(['move lunch']);
    expect(textbox).toHaveValue('');
  });

  it('leaves Shift+Enter and native text-editing shortcuts untouched', async () => {
    const sent: string[] = [];
    const { getByRole } = render(ChatPane, {
      props: { messages: [] },
      events: {
        send: (event: CustomEvent<string>) => sent.push(event.detail),
      },
    });
    const textbox = getByRole('textbox', { name: 'Planning request' });

    await fireEvent.input(textbox, { target: { value: 'first line' } });
    const newline = createEvent.keyDown(textbox, {
      key: 'Enter',
      shiftKey: true,
      cancelable: true,
    });
    const undo = createEvent.keyDown(textbox, {
      key: 'z',
      ctrlKey: true,
      cancelable: true,
    });
    await fireEvent(textbox, newline);
    await fireEvent.input(textbox, {
      target: { value: 'first line\nsecond line' },
    });
    await fireEvent(textbox, undo);

    expect(newline.defaultPrevented).toBe(false);
    expect(undo.defaultPrevented).toBe(false);
    expect(sent).toEqual([]);
    expect(textbox).toHaveValue('first line\nsecond line');
  });

  it('blocks composer and mic behavior while disabled', async () => {
    const sent: string[] = [];
    let micCount = 0;
    const { getByRole } = render(ChatPane, {
      props: { messages: [], disabled: true },
      events: {
        send: (event: CustomEvent<string>) => sent.push(event.detail),
        mic: () => { micCount += 1; },
      },
    });
    const textbox = getByRole('textbox', { name: 'Planning request' });
    const send = getByRole('button', { name: 'Send message' });
    const mic = getByRole('button', { name: 'Voice input' });

    expect(textbox).toBeDisabled();
    expect(send).toBeDisabled();
    expect(mic).toBeDisabled();
    await fireEvent.keyDown(textbox, { key: 'Enter' });
    await fireEvent.click(send);
    await fireEvent.click(mic);

    expect(sent).toEqual([]);
    expect(micCount).toBe(0);
  });

  it('dispatches the transcript index when an assistant message is disliked', async () => {
    const disliked: Array<{ index: number }> = [];
    const { getAllByRole } = render(ChatPane, {
      props: {
        messages: [
          { role: 'user', content: 'Move lunch' },
          { role: 'assistant', content: 'Here is a plan.' },
          { role: 'assistant', content: 'And an alternative.' },
        ],
      },
      events: {
        dislike: (event: CustomEvent<{ index: number }>) => {
          disliked.push(event.detail);
        },
      },
    });

    await fireEvent.click(
      getAllByRole('button', { name: 'dislike this result' })[1],
    );

    expect(disliked).toEqual([{ index: 2 }]);
  });

  it('dispatches mic and exposes accessible names for every control', async () => {
    let micCount = 0;
    const { getByRole } = render(ChatPane, {
      props: {
        messages: [{ role: 'assistant', content: 'How can I help?' }],
      },
      events: {
        mic: () => { micCount += 1; },
      },
    });

    expect(getByRole('textbox', { name: 'Planning request' })).toBeTruthy();
    expect(getByRole('button', { name: 'Send message' })).toBeTruthy();
    expect(getByRole('button', { name: 'dislike this result' })).toBeTruthy();
    const mic = getByRole('button', { name: 'Voice input' });
    await fireEvent.click(mic);

    expect(micCount).toBe(1);
  });

  it('keeps keyboard focus visible with the shared focus-ring token', () => {
    const focusRule = chatPaneSource.match(
      /\.composer:focus-within\s*\{([^}]*)\}/s,
    )?.[1] ?? '';

    expect(focusRule).toContain('var(--focus-ring)');
    expect(chatPaneSource).not.toMatch(
      /textarea\s*\{[^}]*outline:\s*(?:0(?:px)?|none)/s,
    );
  });
});

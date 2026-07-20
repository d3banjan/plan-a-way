// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { appSurfaceShortcut, calendarHistoryAction } from './shortcuts';

type ShortcutEvent = Parameters<typeof calendarHistoryAction>[0];

function shortcutEvent(
  target: EventTarget | null,
  overrides: Partial<Omit<ShortcutEvent, 'target'>> = {},
): ShortcutEvent {
  return {
    key: 'z',
    altKey: false,
    ctrlKey: false,
    metaKey: true,
    shiftKey: false,
    target,
    ...overrides,
  };
}

describe('calendarHistoryAction', () => {
  it('maps desktop Ctrl/Meta+Z history gestures outside editable controls', () => {
    const target = document.createElement('div');

    expect(calendarHistoryAction(shortcutEvent(target, { ctrlKey: true, metaKey: false }))).toBe('undo');
    expect(calendarHistoryAction(shortcutEvent(target, { metaKey: true }))).toBe('undo');
    expect(
      calendarHistoryAction(shortcutEvent(target, { key: 'Z', ctrlKey: true, metaKey: false, shiftKey: true })),
    ).toBe('redo');
    expect(calendarHistoryAction(shortcutEvent(target, { key: 'Z', metaKey: true, shiftKey: true }))).toBe('redo');
  });

  it('leaves input, textarea, and select history to the browser', () => {
    const editables = [
      document.createElement('input'),
      document.createElement('textarea'),
      document.createElement('select'),
    ];

    for (const target of editables) {
      expect(calendarHistoryAction(shortcutEvent(target))).toBeNull();
      expect(calendarHistoryAction(shortcutEvent(target, { key: 'Z', shiftKey: true }))).toBeNull();
    }
  });

  it('leaves contenteditable descendants to the browser', () => {
    const editor = document.createElement('div');
    const nested = document.createElement('span');
    editor.setAttribute('contenteditable', 'true');
    editor.append(nested);

    expect(calendarHistoryAction(shortcutEvent(editor))).toBeNull();
    expect(calendarHistoryAction(shortcutEvent(nested, { key: 'Z', shiftKey: true }))).toBeNull();
  });

  it('ignores unmodified Z and all arrow-key selection gestures', () => {
    const target = document.createElement('div');

    expect(calendarHistoryAction(shortcutEvent(target, { metaKey: false }))).toBeNull();
    expect(calendarHistoryAction(shortcutEvent(target, { key: 'ArrowLeft' }))).toBeNull();
    expect(calendarHistoryAction(shortcutEvent(target, { key: 'ArrowRight', shiftKey: true }))).toBeNull();
  });
});

describe('appSurfaceShortcut', () => {
  it('opens evals with an unmodified E outside editors', () => {
    const target = document.createElement('div');

    expect(appSurfaceShortcut(shortcutEvent(target, {
      key: 'e',
      metaKey: false,
    }))).toBe('evals');
  });

  it('preserves E input and modified E gestures inside editors', () => {
    const textarea = document.createElement('textarea');

    expect(appSurfaceShortcut(shortcutEvent(textarea, {
      key: 'e',
      metaKey: false,
    }))).toBeNull();
    expect(appSurfaceShortcut(shortcutEvent(document.createElement('div'), {
      key: 'e',
      ctrlKey: true,
      metaKey: false,
    }))).toBeNull();
  });
});

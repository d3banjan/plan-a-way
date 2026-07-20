// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import CalendarView from './CalendarView.svelte';
import type { CalEvent } from '../sandbox/types';

const events: CalEvent[] = [
  { id: 'dean', kind: 'event', title: 'meeting with Dean', start: '2026-07-18T11:15:00', end: '2026-07-18T11:45:00' },
  { id: 'call', kind: 'note', title: 'call restaurant', start: '2026-07-18T09:00:00', end: null },
];

function fakeDataTransfer(id = ''): DataTransfer {
  const store: Record<string, string> = id ? { 'text/plain': id } : {};
  return {
    dropEffect: 'none',
    effectAllowed: 'all',
    getData: (type: string) => store[type] ?? '',
    setData: (type: string, value: string) => {
      store[type] = value;
    },
  } as unknown as DataTransfer;
}

function cardFor(container: HTMLElement, title: string): HTMLElement {
  const card = [...container.querySelectorAll<HTMLElement>('.band-card')].find(
    (node) => node.textContent?.includes(title),
  );
  if (!card) throw new Error(`no card for ${title}`);
  return card;
}

describe('CalendarView drag-and-drop', () => {
  it('marks timed cards draggable and leaves notes/ghosts fixed when editable', () => {
    const { container } = render(CalendarView as never, {
      props: { events, view: 'day', anchorDate: '2026-07-18', editable: true },
    } as never);

    expect(cardFor(container, 'meeting with Dean').getAttribute('draggable')).toBe('true');
    expect(cardFor(container, 'call restaurant').getAttribute('draggable')).toBe('false');
  });

  it('is not draggable when editable is false', () => {
    const { container } = render(CalendarView as never, {
      props: { events, view: 'day', anchorDate: '2026-07-18', editable: false },
    } as never);

    expect(cardFor(container, 'meeting with Dean').getAttribute('draggable')).toBe('false');
  });

  it('dispatches move with the drop target date and hour', async () => {
    const move = vi.fn();
    const { container } = render(CalendarView as never, {
      props: { events, view: 'day', anchorDate: '2026-07-18', editable: true },
      events: { move: (event: CustomEvent) => move(event.detail) },
    } as never);

    const cell = container.querySelector<HTMLElement>('[aria-label="2026-07-18, 09:00 hour band"]');
    expect(cell).not.toBeNull();
    await fireEvent.drop(cell!, { dataTransfer: fakeDataTransfer('dean') });

    expect(move).toHaveBeenCalledWith({ id: 'dean', date: '2026-07-18', hour: 9 });
  });

  it('ignores drops when editable is false', async () => {
    const move = vi.fn();
    const { container } = render(CalendarView as never, {
      props: { events, view: 'day', anchorDate: '2026-07-18', editable: false },
      events: { move: (event: CustomEvent) => move(event.detail) },
    } as never);

    const cell = container.querySelector<HTMLElement>('[aria-label="2026-07-18, 09:00 hour band"]');
    await fireEvent.drop(cell!, { dataTransfer: fakeDataTransfer('dean') });

    expect(move).not.toHaveBeenCalled();
  });
});

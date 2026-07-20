// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import CalendarNavigator from './CalendarNavigator.svelte';
import navigatorSource from './CalendarNavigator.svelte?raw';

describe('CalendarNavigator', () => {
  it('renders and emits day navigation without changing the controlled label', async () => {
    const changes: string[] = [];
    const { getByRole, rerender } = render(CalendarNavigator, {
      props: {
        anchorDate: '2026-07-18',
        today: '2026-07-19',
        view: 'day',
      },
      events: {
        change: (event: CustomEvent<string>) => changes.push(event.detail),
      },
    });

    const navigation = getByRole('group', { name: 'Calendar navigation' });
    const controls = within(navigation);
    expect(controls.getByText('Sat, Jul 18, 2026')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(controls.getAllByRole('button')).toHaveLength(3);

    const previous = controls.getByRole('button', { name: 'Previous day' });
    const today = controls.getByRole('button', { name: 'Today' });
    const next = controls.getByRole('button', { name: 'Next day' });
    expect(previous).toHaveTextContent('Previous');
    expect(today).toHaveTextContent('Today');
    expect(next).toHaveTextContent('Next');

    await fireEvent.click(previous);
    await fireEvent.click(today);
    await fireEvent.click(next);

    expect(changes).toEqual([
      '2026-07-17',
      '2026-07-19',
      '2026-07-19',
    ]);
    expect(controls.getByText('Sat, Jul 18, 2026')).toBeInTheDocument();

    await rerender({
      anchorDate: '2026-07-19',
      today: '2026-07-19',
      view: 'day',
    });
    expect(controls.getByText('Sun, Jul 19, 2026')).toBeInTheDocument();
  });

  it('renders the Monday-Sunday period and emits week navigation', async () => {
    const changes: string[] = [];
    const { getByRole } = render(CalendarNavigator, {
      props: {
        anchorDate: '2026-07-18',
        today: '2026-07-19',
        view: 'week',
      },
      events: {
        change: (event: CustomEvent<string>) => changes.push(event.detail),
      },
    });

    const controls = within(
      getByRole('group', { name: 'Calendar navigation' }),
    );
    expect(
      controls.getByText('Jul 13, 2026 – Jul 19, 2026'),
    ).toBeInTheDocument();

    await fireEvent.click(
      controls.getByRole('button', { name: 'Previous week' }),
    );
    await fireEvent.click(
      controls.getByRole('button', { name: 'Today' }),
    );
    await fireEvent.click(
      controls.getByRole('button', { name: 'Next week' }),
    );

    expect(changes).toEqual([
      '2026-07-11',
      '2026-07-19',
      '2026-07-25',
    ]);
  });

  it('disables all three controls and emits nothing', async () => {
    const changes: string[] = [];
    const { getByRole } = render(CalendarNavigator, {
      props: {
        anchorDate: '2026-07-18',
        today: '2026-07-19',
        view: 'day',
        disabled: true,
      },
      events: {
        change: (event: CustomEvent<string>) => changes.push(event.detail),
      },
    });

    const buttons = within(
      getByRole('group', { name: 'Calendar navigation' }),
    ).getAllByRole('button');
    expect(buttons).toHaveLength(3);

    for (const button of buttons) {
      expect(button).toBeDisabled();
      await fireEvent.click(button);
    }

    expect(changes).toEqual([]);
  });

  it('uses intrinsic token-backed responsive styles', () => {
    const styles =
      navigatorSource.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';

    expect(styles).toContain('var(--border)');
    expect(styles).toMatch(/flex-wrap:\s*wrap/);
    expect(styles).not.toMatch(/position:\s*(?:absolute|fixed)/);
    expect(styles).not.toMatch(/#[0-9a-f]{3,8}/i);
    expect(styles).not.toMatch(
      /--[\w-]*(?:width|height)[\w-]*\s*:/i,
    );
    expect(styles).not.toMatch(
      /calc\(\s*100(?:d)?(?:vh|vw)\b/i,
    );
  });
});

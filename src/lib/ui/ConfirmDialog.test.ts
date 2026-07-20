// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { createEvent, fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { ResolvedOp } from '../sandbox/types';
import type { Conflict } from '../sandbox/validate';
import ConfirmDialog from './ConfirmDialog.svelte';
import confirmDialogSource from './ConfirmDialog.svelte?raw';

const ops: ResolvedOp[] = [
  {
    op: 'add_event',
    id: 'dentist',
    title: 'Dentist',
    start: '2026-07-18T09:00:00',
    end: '2026-07-18T09:30:00',
    emoji: '🦷',
    reason: 'Keeps the morning appointment.',
  },
  {
    op: 'block_time',
    id: 'focus',
    title: 'Deep work',
    start: '2026-07-18T14:00:00',
    end: '2026-07-18T15:00:00',
    emoji: '🧠',
    reason: 'Protects an uninterrupted hour.',
  },
  {
    op: 'add_note',
    id: 'call',
    title: 'Call ahead',
    start: '2026-07-18T11:45:00',
    emoji: '☎️',
    reason: 'Check table availability before lunch.',
  },
  {
    op: 'move_event',
    id: 'lunch',
    start: '2026-07-18T15:00:00',
    end: '2026-07-18T16:00:00',
    reason: 'Avoids the focus block.',
  },
  {
    op: 'delete_event',
    id: 'old',
    reason: 'The appointment was cancelled.',
  },
];

const conflicts: Conflict[] = [
  {
    kind: 'overlap',
    message: '“Dentist” overlaps “Daily briefing”',
    eventIds: ['dentist', 'briefing'],
  },
];

describe('ConfirmDialog', () => {
  it('renders every operation summary and reason', () => {
    const { getByText } = render(ConfirmDialog, {
      props: { ops, conflicts: [], open: true },
    });

    expect(getByText('Add “Dentist” · 09:00–09:30')).toBeTruthy();
    expect(getByText('Block “Deep work” · 14:00–15:00')).toBeTruthy();
    expect(getByText('Add note “Call ahead” · 11:45')).toBeTruthy();
    expect(getByText('Move event · 15:00–16:00')).toBeTruthy();
    expect(getByText('Remove event')).toBeTruthy();
    for (const op of ops) {
      expect(getByText(op.reason!)).toBeTruthy();
    }
  });

  it('shows the honest clean state only when there are no conflicts', () => {
    const { getByRole, getByText, queryByRole } = render(ConfirmDialog, {
      props: { ops, conflicts: [], open: true },
    });

    expect(getByRole('status')).toHaveTextContent('✓ No conflicts found');
    expect(getByText('No conflicts found')).toBeTruthy();
    expect(queryByRole('alert')).toBeNull();
  });

  it('replaces the clean state with explicit non-color conflict warnings', () => {
    const { getByRole, queryByText } = render(ConfirmDialog, {
      props: { ops, conflicts, open: true },
    });

    expect(queryByText('No conflicts found')).toBeNull();
    expect(getByRole('alert')).toHaveTextContent(
      '⚠ Conflict: “Dentist” overlaps “Daily briefing”',
    );
  });

  it('dispatches apply and cancel from the exact action labels', async () => {
    let applyCount = 0;
    let cancelCount = 0;
    const { getByRole } = render(ConfirmDialog, {
      props: { ops, conflicts: [], open: true },
      events: {
        apply: () => { applyCount += 1; },
        cancel: () => { cancelCount += 1; },
      },
    });

    await fireEvent.click(
      getByRole('button', { name: 'Approve preview (⌘↵)' }),
    );
    await fireEvent.click(
      getByRole('button', { name: 'Keep current (Esc)' }),
    );

    expect(applyCount).toBe(1);
    expect(cancelCount).toBe(1);
  });

  it('dispatches apply for both Cmd+Enter and Ctrl+Enter', async () => {
    let applyCount = 0;
    render(ConfirmDialog, {
      props: { ops, conflicts: [], open: true },
      events: { apply: () => { applyCount += 1; } },
    });
    const commandEnter = createEvent.keyDown(window, {
      key: 'Enter',
      metaKey: true,
      cancelable: true,
    });
    const controlEnter = createEvent.keyDown(window, {
      key: 'Enter',
      ctrlKey: true,
      cancelable: true,
    });

    await fireEvent(window, commandEnter);
    await fireEvent(window, controlEnter);

    expect(commandEnter.defaultPrevented).toBe(true);
    expect(controlEnter.defaultPrevented).toBe(true);
    expect(applyCount).toBe(2);
  });

  it('dispatches cancel on Escape', async () => {
    let cancelCount = 0;
    render(ConfirmDialog, {
      props: { ops, conflicts: [], open: true },
      events: { cancel: () => { cancelCount += 1; } },
    });
    const escape = createEvent.keyDown(window, {
      key: 'Escape',
      cancelable: true,
    });

    await fireEvent(window, escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(cancelCount).toBe(1);
  });

  it('renders and handles no dialog behavior while closed', async () => {
    let applyCount = 0;
    let cancelCount = 0;
    const { queryByRole } = render(ConfirmDialog, {
      props: { ops, conflicts, open: false },
      events: {
        apply: () => { applyCount += 1; },
        cancel: () => { cancelCount += 1; },
      },
    });
    const commandEnter = createEvent.keyDown(window, {
      key: 'Enter',
      metaKey: true,
      cancelable: true,
    });
    const escape = createEvent.keyDown(window, {
      key: 'Escape',
      cancelable: true,
    });

    await fireEvent(window, commandEnter);
    await fireEvent(window, escape);

    expect(queryByRole('dialog')).toBeNull();
    expect(commandEnter.defaultPrevented).toBe(false);
    expect(escape.defaultPrevented).toBe(false);
    expect(applyCount).toBe(0);
    expect(cancelCount).toBe(0);
  });

  it('moves focus into the labeled dialog whenever it opens', async () => {
    const { getByRole, queryByRole, rerender } = render(ConfirmDialog, {
      props: { ops, conflicts: [], open: false },
    });
    expect(queryByRole('dialog')).toBeNull();

    await rerender({ ops, conflicts: [], open: true });

    expect(
      getByRole('dialog', { name: 'Review 5 changes' }),
    ).toHaveFocus();
  });

  it('keeps placement composable and contains responsive overflow', () => {
    const dialogRule = confirmDialogSource.match(
      /\.dialog\s*\{([^}]*)\}/s,
    )?.[1] ?? '';
    const changesRule = confirmDialogSource.match(
      /\.changes\s*\{([^}]*)\}/s,
    )?.[1] ?? '';
    const actionsRule = confirmDialogSource.match(
      /\.actions\s*\{([^}]*)\}/s,
    )?.[1] ?? '';

    expect(confirmDialogSource).not.toMatch(/position:\s*(?:absolute|fixed)/);
    expect(dialogRule).toMatch(/max-height:[^;]*dvh/);
    expect(changesRule).toContain('overflow-y: auto');
    expect(actionsRule).toContain('flex-wrap: wrap');
    expect(confirmDialogSource).toMatch(/@media\s*\(max-width:/);
  });
});

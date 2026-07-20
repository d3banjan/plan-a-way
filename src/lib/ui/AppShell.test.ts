// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import AppShellHarness from './AppShell.test-harness.svelte';
import appShellSource from './AppShell.svelte?raw';

describe('AppShell', () => {
  it('composes calendar, chat, and the desktop shortcut legend', () => {
    const { getByRole, getByText } = render(AppShellHarness);

    expect(getByText('Calendar content')).toBeTruthy();
    expect(getByText('Chat content')).toBeTruthy();
    expect(getByRole('contentinfo', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it('keeps semantic mobile order and uses named desktop grid areas', () => {
    const calendarIndex = appShellSource.indexOf('class="pane calendar"');
    const chatIndex = appShellSource.indexOf('class="pane chat"');
    const mobileRules = appShellSource.match(
      /@media\s*\(max-width:\s*850px\)\s*\{([\s\S]*)\}\s*<\/style>/,
    )?.[1] ?? '';

    expect(calendarIndex).toBeGreaterThan(-1);
    expect(chatIndex).toBeGreaterThan(calendarIndex);
    expect(appShellSource).toMatch(/grid-template-areas:\s*"chat calendar"/);
    expect(mobileRules).toMatch(/grid-template-areas:\s*"calendar"\s*"chat"/);
    expect(appShellSource).toContain('<slot name="calendar"');
    expect(appShellSource).toContain('<slot name="chat"');
    expect(appShellSource).not.toContain('--legend-height');
    expect(appShellSource).not.toMatch(/position:\s*(?:absolute|fixed)/);
  });

  it('reserves a compact intrinsic chat row on short mobile screens', () => {
    const mobileRules = appShellSource.match(
      /@media\s*\(max-width:\s*850px\)\s*\{([\s\S]*)\}\s*<\/style>/,
    )?.[1] ?? '';

    expect(mobileRules).toMatch(
      /grid-template-rows:\s*minmax\(0,\s*1fr\)\s*clamp\(14rem,\s*40dvh,\s*23rem\)/,
    );
    expect(mobileRules).not.toMatch(/position:\s*(?:absolute|fixed)/);
  });
});

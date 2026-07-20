// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { ThemePreference } from './theme';
import ThemeToggle from './ThemeToggle.svelte';
import themeToggleSource from './ThemeToggle.svelte?raw';

describe('ThemeToggle', () => {
  it('preserves the controlled tri-state preference and emits selections', async () => {
    const changes: ThemePreference[] = [];
    const { getByRole, rerender } = render(ThemeToggle, {
      props: { theme: 'system' },
      events: {
        change: (event: CustomEvent<ThemePreference>) => changes.push(event.detail),
      },
    });

    const system = getByRole('button', { name: 'System' });
    const light = getByRole('button', { name: 'Light' });
    const dark = getByRole('button', { name: 'Dark' });
    expect(system).toHaveAttribute('aria-pressed', 'true');
    expect(light).toHaveAttribute('aria-pressed', 'false');
    expect(dark).toHaveAttribute('aria-pressed', 'false');

    await fireEvent.click(dark);

    expect(changes).toEqual(['dark']);
    expect(system).toHaveAttribute('aria-pressed', 'true');
    expect(dark).toHaveAttribute('aria-pressed', 'false');

    await rerender({ theme: 'dark' });
    expect(system).toHaveAttribute('aria-pressed', 'false');
    expect(dark).toHaveAttribute('aria-pressed', 'true');

    await fireEvent.click(system);
    expect(changes).toEqual(['dark', 'system']);
  });

  it('uses tokens and owns no downstream placement', () => {
    const styles = themeToggleSource.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';

    expect(styles).toContain('var(--focus-ring)');
    expect(styles).not.toMatch(/position:\s*(?:absolute|fixed)/);
    expect(styles).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import ShortcutLegend from './ShortcutLegend.svelte';
import shortcutLegendSource from './ShortcutLegend.svelte?raw';

describe('ShortcutLegend', () => {
  it('renders the exact cross-platform desktop shortcut labels', () => {
    const { getByRole } = render(ShortcutLegend);
    const legend = getByRole('contentinfo', { name: 'Keyboard shortcuts' });

    for (const label of [
      'Enter',
      'Ctrl/⌘ Enter',
      'Ctrl/⌘ Z',
      'Ctrl/⌘ ⇧ Z',
      'Esc',
      'E',
    ]) {
      expect(within(legend).getByText(label, { selector: 'kbd' })).toBeTruthy();
    }
  });

  it('is source-hidden on mobile and sizes intrinsically', () => {
    const baseRule = shortcutLegendSource.match(/\.legend\s*\{([^}]*)\}/s)?.[1] ?? '';

    expect(shortcutLegendSource).toMatch(
      /@media\s*\(max-width:\s*850px\)[\s\S]*?\.legend\s*\{[^}]*display:\s*none/s,
    );
    expect(baseRule).not.toMatch(/(?:min-)?height\s*:/);
    expect(shortcutLegendSource).not.toContain('--legend-height');
    expect(shortcutLegendSource).not.toMatch(/position:\s*(?:absolute|fixed)/);
  });
});

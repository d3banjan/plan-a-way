// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type {
  ModelCatalogState,
  ModelOption,
} from '../llm/models/types';
import ModelSelect from './ModelSelect.svelte';
import modelSelectSource from './ModelSelect.svelte?raw';

function option(overrides: Partial<ModelOption> = {}): ModelOption {
  return {
    providerId: 'openai',
    id: 'gpt-5.6-luna',
    displayName: 'Luna Planner',
    lifecycle: 'stable',
    plannerCompatible: true,
    selectable: true,
    currentLineup: true,
    group: 'recommended',
    estimatedPlannerCostUsd: 0.0000022,
    price: {
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 6,
      units: 'usd_per_million_tokens',
      asOf: '2026-07-18',
      source: 'https://example.test/pricing',
    },
    ...overrides,
  };
}

function catalog(overrides: Partial<ModelCatalogState> = {}): ModelCatalogState {
  return {
    providerId: 'openai',
    status: 'ready',
    source: 'live',
    models: [option()],
    selectedModel: 'gpt-5.6-luna',
    stale: false,
    accountVerified: true,
    fetchedAt: '2026-07-18T12:00:00.000Z',
    ...overrides,
  };
}

describe('ModelSelect', () => {
  it('explains fallback rows are not verified for the current key', () => {
    const { getByRole, getByText } = render(ModelSelect, {
      props: {
        catalog: catalog({
          status: 'idle',
          source: 'fallback',
          stale: true,
          accountVerified: false,
          fetchedAt: undefined,
        }),
      },
    });

    expect(getByRole('status')).toHaveTextContent(
      'Add a key to check models available to your account',
    );
    expect(getByText('Not verified for this key')).toBeTruthy();
    expect(getByRole('combobox', { name: 'Model' })).toHaveValue(
      'gpt-5.6-luna',
    );
    expect(getByRole('button', { name: 'Check available models' })).toBeEnabled();
  });

  it('keeps rows visible but disables changes while checking models', () => {
    const { getByRole } = render(ModelSelect, {
      props: {
        catalog: catalog({ status: 'loading', stale: true }),
      },
    });
    const select = getByRole('combobox', { name: 'Model' });

    expect(select).toBeDisabled();
    expect(within(select).getByRole('option', { name: /gpt-5\.6-luna/ }))
      .toBeTruthy();
    expect(getByRole('status')).toHaveTextContent('Checking available models…');
    expect(getByRole('button', { name: 'Checking available models' }))
      .toBeDisabled();
  });

  it('groups every selectable readiness class and dispatches ID-only intents', async () => {
    const changes: unknown[] = [];
    const refreshes: unknown[] = [];
    const ready = catalog({
      models: [
        option(),
        option({
          id: 'gpt-5.6-terra',
          displayName: 'Terra',
          group: 'compatible',
          estimatedPlannerCostUsd: 0.0000055,
        }),
        option({
          id: 'gpt-unpriced',
          displayName: 'Research alias',
          group: 'unpriced',
          estimatedPlannerCostUsd: undefined,
        }),
        option({
          id: 'gpt-preview',
          displayName: 'Preview channel',
          lifecycle: 'preview',
          currentLineup: false,
          group: 'preview',
          estimatedPlannerCostUsd: 0.00001,
        }),
      ],
    });
    const { getByRole } = render(ModelSelect, {
      props: { catalog: ready },
      events: {
        change: (event: CustomEvent<string>) => changes.push(event.detail),
        refresh: (event: CustomEvent<void>) => refreshes.push(event.detail),
      },
    });
    const select = getByRole('combobox', { name: 'Model' });
    const labels = [...select.querySelectorAll('optgroup')]
      .map((group) => group.getAttribute('label'));

    expect(labels).toEqual([
      'Recommended',
      'Other compatible',
      'Compatible, price unknown',
      'Preview',
    ]);
    expect(within(select).getByRole('option', {
      name: 'gpt-5.6-luna — Luna Planner · Lowest estimated cost in current lineup',
    })).toBeTruthy();
    expect(getByRole('status')).toHaveTextContent(
      'Key accepted; 4 compatible models. Price snapshot: 2026-07-18.',
    );

    await fireEvent.change(select, { target: { value: 'gpt-5.6-terra' } });
    await fireEvent.click(getByRole('button', { name: 'Refresh models' }));

    expect(changes).toEqual(['gpt-5.6-terra']);
    expect(refreshes).toHaveLength(1);
  });

  it('keeps unknown and incompatible live rows out of selection and in a disclosure', async () => {
    const { getByRole, getByText } = render(ModelSelect, {
      props: {
        catalog: catalog({
          providerId: 'gemini',
          models: [
            option({
              providerId: 'gemini',
              id: 'gemini-3.1-flash-lite',
              displayName: 'Gemini Flash Lite',
            }),
            option({
              providerId: 'gemini',
              id: 'gemma-4-26b-a4b-it',
              displayName: 'Gemma 4 26B',
              plannerCompatible: false,
              selectable: false,
              lifecycle: 'stable',
              group: 'unavailable',
              estimatedPlannerCostUsd: 0,
            }),
            option({
              providerId: 'gemini',
              id: 'future-model',
              displayName: 'Future model',
              plannerCompatible: false,
              selectable: false,
              lifecycle: 'unknown',
              currentLineup: false,
              group: 'unavailable',
              estimatedPlannerCostUsd: undefined,
            }),
          ],
          selectedModel: 'gemini-3.1-flash-lite',
        }),
      },
    });
    const select = getByRole('combobox', { name: 'Model' });

    expect(within(select).queryByRole('option', { name: /gemma-4/ }))
      .not.toBeInTheDocument();
    expect(within(select).queryByRole('option', { name: /future-model/ }))
      .not.toBeInTheDocument();

    const summary = getByText('Other accessible models');
    const details = summary.closest('details');
    expect(details).not.toHaveAttribute('open');
    await fireEvent.click(summary);
    expect(details).toHaveAttribute('open');
    expect(getByText(/gemma-4-26b-a4b-it/)).toBeTruthy();
    expect(getByText(/future-model/)).toBeTruthy();
  });

  it.each([
    ['OpenAI 401: invalid key', 'Key not accepted or not authorized.'],
    ['OpenAI 403: forbidden', 'Key not accepted or not authorized.'],
    ['OpenAI 429: quota', 'Model check was rate-limited. Wait a moment and retry.'],
    ['OpenAI: offline', 'Couldn’t reach the provider to check models.'],
    ['OpenAI: CORS blocked', 'Model check was blocked by browser CORS policy.'],
    ['OpenAI: malformed model catalog response', 'Provider returned a malformed model catalog.'],
    ['OpenAI: unexpected failure', 'Model check failed.'],
  ])('maps %s to distinct safe recovery copy', (error, expected) => {
    const { getByRole, getByText } = render(ModelSelect, {
      props: {
        catalog: catalog({ status: 'error', stale: true, error }),
      },
    });

    expect(getByRole('status')).toHaveTextContent(expected);
    expect(getByRole('status')).toHaveTextContent(error);
    expect(getByText('Not verified for this key')).toBeTruthy();
    expect(getByRole('button', { name: 'Retry model check' })).toBeEnabled();
  });

  it('does not present retained error rows as verified for the current key', () => {
    const { getByText } = render(ModelSelect, {
      props: {
        catalog: catalog({
          status: 'error',
          stale: true,
          accountVerified: true,
          error: 'OpenAI 401: rejected',
          models: [
            option(),
            option({
              id: 'unknown-row',
              displayName: 'Unknown row',
              plannerCompatible: false,
              selectable: false,
              lifecycle: 'unknown',
              currentLineup: false,
              group: 'unavailable',
              price: undefined,
              estimatedPlannerCostUsd: undefined,
            }),
          ],
        }),
      },
    });

    expect(getByText('Not verified for this key')).toBeTruthy();
    expect(getByText('Other known models')).toBeTruthy();
  });

  it('explains and disables a live catalog with no compatible planner model', () => {
    const { getByRole } = render(ModelSelect, {
      props: {
        catalog: catalog({
          providerId: 'gemini',
          models: [option({
            providerId: 'gemini',
            id: 'gemma-4-26b-a4b-it',
            displayName: 'Gemma 4 26B',
            plannerCompatible: false,
            selectable: false,
            group: 'unavailable',
          })],
          selectedModel: null,
        }),
      },
    });

    expect(getByRole('combobox', { name: 'Model' })).toBeDisabled();
    expect(getByRole('status')).toHaveTextContent(
      'Key accepted; accessible models were found, but none match the planner structured-output contract.',
    );
  });

  it('distinguishes an empty verified catalog from incompatible returned models', () => {
    const { getByRole } = render(ModelSelect, {
      props: {
        catalog: catalog({ models: [], selectedModel: null }),
      },
    });

    expect(getByRole('combobox', { name: 'Model' })).toBeDisabled();
    expect(getByRole('status')).toHaveTextContent(
      'Key accepted; the provider returned no models for this account.',
    );
    expect(getByRole('status')).not.toHaveTextContent('models were found');
  });

  it('allows an explicit choice when compatible preview rows have no automatic default', async () => {
    const changes: string[] = [];
    const { getByRole } = render(ModelSelect, {
      props: {
        catalog: catalog({
          models: [option({
            id: 'gpt-preview-only',
            displayName: 'Preview only',
            lifecycle: 'preview',
            currentLineup: false,
            group: 'preview',
          })],
          selectedModel: null,
        }),
      },
      events: {
        change: (event: CustomEvent<string>) => changes.push(event.detail),
      },
    });
    const select = getByRole('combobox', { name: 'Model' });

    expect(select).toBeEnabled();
    expect(getByRole('status')).toHaveTextContent(
      'Key accepted; 1 compatible model is available. Choose one to enable planning and evaluations.',
    );
    await fireEvent.change(select, { target: { value: 'gpt-preview-only' } });
    expect(changes).toEqual(['gpt-preview-only']);
  });

  it('uses intrinsic token-backed layout without owning pane placement', () => {
    const styles = modelSelectSource.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';

    expect(styles).toContain('minmax(0, 1fr)');
    expect(styles).toContain('width: 100%');
    expect(styles).not.toMatch(/(?:^|[;{\s])width:\s*\d+(?:px|rem)/m);
    expect(styles).not.toMatch(/position:\s*(?:absolute|fixed)/);
    expect(styles).not.toMatch(/\b(?:vw|vh|dvh)\b/);
    expect(styles).not.toMatch(/var\(--(?:app|shell|pane|calendar|chat)-/);
    expect(styles).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});

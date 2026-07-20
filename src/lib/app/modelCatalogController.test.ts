import { describe, expect, it, vi } from 'vitest';
import type {
  DiscoveredModel,
  GenerationConfigEvidence,
  ModelCatalogState,
  ProviderId,
} from '../llm/models/types';
import type { Provider } from '../llm/types';
import { createModelCatalogController } from './modelCatalogController';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function discovered(providerId: ProviderId, id: string): DiscoveredModel {
  return { providerId, id, displayName: id };
}

function generationEvidence(): GenerationConfigEvidence {
  return {
    endpoint: 'test',
    apiRevision: 'test',
    behaviorHeaders: {},
    responseFormat: 'json_schema',
    maxOutputTokens: 'provider-default/unknown',
    temperature: 'provider-default/unknown',
    topP: 'provider-default/unknown',
    reasoning: 'provider-default/unknown',
    seed: 'unsupported',
  };
}

function provider(
  id: ProviderId,
  fallbackModels: readonly string[],
  discoverModels: Provider['discoverModels'],
): Provider {
  return {
    id,
    label: id,
    fallbackModels,
    discoverModels,
    generationConfigEvidence: generationEvidence,
    async plan() {
      throw new Error('not used by catalog tests');
    },
  };
}

function harness(options: {
  providers?: Partial<Record<ProviderId, Provider>>;
  preferred?: Partial<Record<ProviderId, string | null>>;
  now?: () => number;
} = {}) {
  const defaultProviders: Record<ProviderId, Provider> = {
    openai: provider(
      'openai',
      ['gpt-5.6-luna', 'gpt-5.6-terra'],
      async () => [discovered('openai', 'gpt-5.6-luna')],
    ),
    anthropic: provider(
      'anthropic',
      ['claude-haiku-4-5-20251001', 'claude-sonnet-5'],
      async () => [discovered('anthropic', 'claude-haiku-4-5-20251001')],
    ),
    gemini: provider(
      'gemini',
      ['gemini-3.1-flash-lite', 'gemini-3.5-flash'],
      async () => [discovered('gemini', 'gemini-3.1-flash-lite')],
    ),
  };
  const providers = { ...defaultProviders, ...options.providers };
  const published: Array<{ providerId: ProviderId; state: ModelCatalogState }> = [];
  const controller = createModelCatalogController({
    getProvider: (providerId) => providers[providerId],
    getPreferredModel: (providerId) => options.preferred?.[providerId] ?? null,
    now: options.now ?? (() => Date.UTC(2026, 6, 18, 12)),
    publish(providerId, state) {
      published.push({ providerId, state });
    },
  });
  return { controller, published };
}

describe('createModelCatalogController', () => {
  it('publishes fallback, loading, then a dated ready catalog', async () => {
    const pending = deferred<DiscoveredModel[]>();
    const discoverModels = vi.fn(() => pending.promise);
    const { controller, published } = harness({
      providers: {
        openai: provider(
          'openai',
          ['gpt-5.6-luna', 'gpt-5.6-terra'],
          discoverModels,
        ),
      },
    });

    const loading = controller.load('openai', ' live-key ');

    expect(discoverModels).toHaveBeenCalledWith(expect.objectContaining({
      apiKey: 'live-key',
      signal: expect.any(AbortSignal),
    }));
    expect(published.map(({ state }) => state.status)).toEqual(['idle', 'loading']);
    expect(published[0].state).toMatchObject({
      source: 'fallback',
      accountVerified: false,
      stale: true,
    });
    expect(published[1].state.models).toEqual(published[0].state.models);

    pending.resolve([
      discovered('openai', 'gpt-5.6-luna'),
      discovered('openai', 'gpt-5.6-terra'),
    ]);

    await expect(loading).resolves.toMatchObject({
      status: 'ready',
      source: 'live',
      selectedModel: 'gpt-5.6-luna',
      accountVerified: true,
      stale: false,
      fetchedAt: '2026-07-18T12:00:00.000Z',
    });
    expect(published.map(({ state }) => state.status)).toEqual([
      'idle',
      'loading',
      'ready',
    ]);
  });

  it('aborts the prior key request and only publishes the second completion', async () => {
    const first = deferred<DiscoveredModel[]>();
    const second = deferred<DiscoveredModel[]>();
    const signals: AbortSignal[] = [];
    const discoverModels = vi.fn(({ signal }: { signal?: AbortSignal }) => {
      if (signal) signals.push(signal);
      return signals.length === 1 ? first.promise : second.promise;
    });
    const { controller, published } = harness({
      providers: {
        openai: provider('openai', ['gpt-5.6-luna'], discoverModels),
      },
    });

    const firstLoad = controller.load('openai', 'first-key');
    const secondLoad = controller.load('openai', 'second-key');

    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    second.resolve([discovered('openai', 'gpt-5.6-terra')]);
    await expect(secondLoad).resolves.toMatchObject({
      selectedModel: 'gpt-5.6-terra',
      status: 'ready',
    });

    first.resolve([discovered('openai', 'gpt-5.6-luna')]);
    await firstLoad;

    expect(controller.state('openai').selectedModel).toBe('gpt-5.6-terra');
    expect(published.filter(({ state }) => state.status === 'ready')).toHaveLength(1);
  });

  it('uses a monotonic token when a provider ignores abort', async () => {
    const first = deferred<DiscoveredModel[]>();
    const second = deferred<DiscoveredModel[]>();
    let call = 0;
    const { controller, published } = harness({
      providers: {
        openai: provider('openai', ['gpt-5.6-luna'], () => {
          call += 1;
          return call === 1 ? first.promise : second.promise;
        }),
      },
    });

    const oldLoad = controller.load('openai', 'old-key');
    const newLoad = controller.load('openai', 'new-key');
    second.resolve([discovered('openai', 'gpt-5.6-terra')]);
    await newLoad;
    first.resolve([discovered('openai', 'gpt-5.6-luna')]);
    await oldLoad;

    expect(controller.state('openai').selectedModel).toBe('gpt-5.6-terra');
    expect(published.filter(({ state }) => state.status === 'ready'))
      .toHaveLength(1);
  });

  it('reset aborts work, removes live proof, and suppresses late completion', async () => {
    const initial = deferred<DiscoveredModel[]>();
    const refresh = deferred<DiscoveredModel[]>();
    const signals: AbortSignal[] = [];
    let call = 0;
    const { controller, published } = harness({
      providers: {
        openai: provider('openai', ['gpt-5.6-luna'], ({ signal }) => {
          if (signal) signals.push(signal);
          call += 1;
          return call === 1 ? initial.promise : refresh.promise;
        }),
      },
    });

    const initialLoad = controller.load('openai', 'key');
    initial.resolve([discovered('openai', 'gpt-5.6-terra')]);
    await initialLoad;
    const refreshing = controller.load('openai', 'key');

    expect(controller.reset('openai')).toMatchObject({
      status: 'idle',
      source: 'fallback',
      accountVerified: false,
      stale: true,
      fetchedAt: undefined,
    });
    expect(signals.at(-1)?.aborted).toBe(true);

    const publicationsAfterReset = published.length;
    refresh.resolve([discovered('openai', 'gpt-5.6-luna')]);
    await refreshing;

    expect(published).toHaveLength(publicationsAfterReset);
    expect(controller.state('openai').source).toBe('fallback');
  });

  it('retains the last good live catalog and redacts a failed refresh', async () => {
    let call = 0;
    const secret = 'key+/=?';
    const { controller } = harness({
      preferred: { openai: 'gpt-5.6-terra' },
      providers: {
        openai: provider('openai', ['gpt-5.6-luna'], async () => {
          call += 1;
          if (call === 1) {
            return [
              discovered('openai', 'gpt-5.6-luna'),
              discovered('openai', 'gpt-5.6-terra'),
            ];
          }
          throw new Error(`denied ${secret} key%2b%2f%3d%3f`);
        }),
      },
    });

    const ready = await controller.load('openai', secret);
    const failed = await controller.load('openai', secret);

    expect(failed).toMatchObject({
      status: 'error',
      source: 'live',
      selectedModel: 'gpt-5.6-terra',
      accountVerified: true,
      stale: true,
      fetchedAt: ready.fetchedAt,
    });
    expect(failed.models).toEqual(ready.models);
    expect(failed.error).toContain('[redacted]');
    expect(failed.error).not.toContain(secret);
    expect(failed.error).not.toContain('key%2b%2f%3d%3f');
  });

  it('keeps provider catalogs independent across provider switches', async () => {
    const { controller } = harness();

    await controller.load('openai', 'openai-key');
    await controller.load('anthropic', 'anthropic-key');

    expect(controller.state('openai')).toMatchObject({
      providerId: 'openai',
      source: 'live',
      selectedModel: 'gpt-5.6-luna',
    });
    expect(controller.state('anthropic')).toMatchObject({
      providerId: 'anthropic',
      source: 'live',
      selectedModel: 'claude-haiku-4-5-20251001',
    });
  });

  it('chooses only selectable rows in the provider current catalog', async () => {
    const { controller, published } = harness({
      providers: {
        gemini: provider('gemini', ['gemini-3.1-flash-lite'], async () => [
          discovered('gemini', 'gemini-3.1-flash-lite'),
          discovered('gemini', 'gemini-3.5-flash'),
          discovered('gemini', 'gemma-4-26b-a4b-it'),
        ]),
      },
    });
    await controller.load('gemini', 'key');

    expect(controller.choose('gemini', 'gemini-3.5-flash').selectedModel)
      .toBe('gemini-3.5-flash');
    expect(published.at(-1)?.state.selectedModel).toBe('gemini-3.5-flash');
    expect(() => controller.choose('gemini', 'gemma-4-26b-a4b-it'))
      .toThrow(/not selectable/i);
    expect(() => controller.choose('openai', 'gemini-3.5-flash'))
      .toThrow(/not selectable/i);
  });

  it('dispose aborts every provider and suppresses all late publications', async () => {
    const openai = deferred<DiscoveredModel[]>();
    const anthropic = deferred<DiscoveredModel[]>();
    const signals: AbortSignal[] = [];
    const { controller, published } = harness({
      providers: {
        openai: provider('openai', ['gpt-5.6-luna'], ({ signal }) => {
          if (signal) signals.push(signal);
          return openai.promise;
        }),
        anthropic: provider(
          'anthropic',
          ['claude-haiku-4-5-20251001'],
          ({ signal }) => {
            if (signal) signals.push(signal);
            return anthropic.promise;
          },
        ),
      },
    });

    const openaiLoad = controller.load('openai', 'openai-key');
    const anthropicLoad = controller.load('anthropic', 'anthropic-key');
    controller.dispose();

    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    const publicationsAfterDispose = published.length;

    openai.resolve([discovered('openai', 'gpt-5.6-luna')]);
    anthropic.resolve([discovered('anthropic', 'claude-haiku-4-5-20251001')]);
    await Promise.all([openaiLoad, anthropicLoad]);

    expect(published).toHaveLength(publicationsAfterDispose);
    expect(published.some(({ state }) => state.status === 'ready')).toBe(false);
  });
});

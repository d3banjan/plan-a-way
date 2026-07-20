import type { Provider } from '../llm/types';
import {
  catalogFromDiscovery,
  fallbackCatalog,
} from '../llm/models/policy';
import type {
  ModelCatalogState,
  ModelOption,
  ProviderId,
} from '../llm/models/types';
import {
  redactSecret,
  requireDiscoveryKey,
} from '../llm/providers/discovery';

export interface ModelCatalogController {
  state(providerId: ProviderId): ModelCatalogState;
  load(providerId: ProviderId, apiKey: string): Promise<ModelCatalogState>;
  reset(providerId: ProviderId): ModelCatalogState;
  choose(providerId: ProviderId, modelId: string): ModelCatalogState;
  dispose(): void;
}

interface ControllerDependencies {
  getProvider(providerId: ProviderId): Provider;
  getPreferredModel(providerId: ProviderId): string | null;
  now(): number;
  publish(providerId: ProviderId, state: ModelCatalogState): void;
}

interface ProviderSlot {
  token: number;
  abortController?: AbortController;
  state: ModelCatalogState;
  lastGood?: ModelCatalogState;
  published: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function frozenModels(models: readonly ModelOption[]): readonly ModelOption[] {
  if (Object.isFrozen(models) && models.every((model) => Object.isFrozen(model))) {
    return models;
  }
  return Object.freeze(models.map((model) => Object.freeze({ ...model })));
}

function frozenState(state: ModelCatalogState): ModelCatalogState {
  return Object.freeze({
    ...state,
    fetchedAt: state.fetchedAt,
    error: state.error,
    models: frozenModels(state.models),
  });
}

function loadingState(state: ModelCatalogState): ModelCatalogState {
  const { error: _error, ...rest } = state;
  return {
    ...rest,
    status: 'loading',
  };
}

export function createModelCatalogController(
  deps: ControllerDependencies,
): ModelCatalogController {
  const slots = new Map<ProviderId, ProviderSlot>();
  let disposed = false;

  function freshFallback(providerId: ProviderId): ModelCatalogState {
    const provider = deps.getProvider(providerId);
    return frozenState(fallbackCatalog(
      providerId,
      provider.fallbackModels,
      deps.getPreferredModel(providerId),
    ));
  }

  function slotFor(providerId: ProviderId): ProviderSlot {
    const existing = slots.get(providerId);
    if (existing) return existing;
    const created: ProviderSlot = {
      token: 0,
      state: freshFallback(providerId),
      published: false,
    };
    slots.set(providerId, created);
    return created;
  }

  function commit(
    providerId: ProviderId,
    slot: ProviderSlot,
    state: ModelCatalogState,
  ): ModelCatalogState {
    const next = frozenState(state);
    slot.state = next;
    if (!disposed) {
      deps.publish(providerId, next);
      slot.published = true;
    }
    return next;
  }

  function isCurrent(
    slot: ProviderSlot,
    token: number,
    abortController: AbortController,
  ): boolean {
    return !disposed
      && slot.token === token
      && slot.abortController === abortController;
  }

  function state(providerId: ProviderId): ModelCatalogState {
    return slotFor(providerId).state;
  }

  async function load(
    providerId: ProviderId,
    apiKey: string,
  ): Promise<ModelCatalogState> {
    const key = requireDiscoveryKey(apiKey);
    if (disposed) throw new Error('Model catalog controller is disposed');

    const slot = slotFor(providerId);
    const provider = deps.getProvider(providerId);
    slot.token += 1;
    const token = slot.token;
    slot.abortController?.abort();
    const abortController = new AbortController();
    slot.abortController = abortController;

    if (!slot.published) commit(providerId, slot, slot.state);
    commit(providerId, slot, loadingState(slot.state));

    try {
      const discovered = await provider.discoverModels({
        apiKey: key,
        signal: abortController.signal,
      });
      if (!isCurrent(slot, token, abortController)) return slot.state;

      const ready = commit(providerId, slot, catalogFromDiscovery(
        providerId,
        discovered,
        deps.getPreferredModel(providerId),
        new Date(deps.now()).toISOString(),
      ));
      slot.lastGood = ready;
      return ready;
    } catch (error) {
      if (!isCurrent(slot, token, abortController) || isAbortError(error)) {
        return slot.state;
      }

      const base = slot.lastGood ?? freshFallback(providerId);
      return commit(providerId, slot, {
        ...base,
        status: 'error',
        stale: true,
        error: redactSecret(errorMessage(error), key),
      });
    } finally {
      if (isCurrent(slot, token, abortController)) {
        slot.abortController = undefined;
      }
    }
  }

  function reset(providerId: ProviderId): ModelCatalogState {
    if (disposed) throw new Error('Model catalog controller is disposed');
    const slot = slotFor(providerId);
    slot.token += 1;
    slot.abortController?.abort();
    slot.abortController = undefined;
    slot.lastGood = undefined;
    return commit(providerId, slot, freshFallback(providerId));
  }

  function choose(providerId: ProviderId, modelId: string): ModelCatalogState {
    if (disposed) throw new Error('Model catalog controller is disposed');
    const slot = slotFor(providerId);
    const selected = slot.state.models.find((model) => (
      model.id === modelId && model.selectable
    ));
    if (!selected) {
      throw new Error(`Model ${modelId} is not selectable for ${providerId}`);
    }

    const chosen = commit(providerId, slot, {
      ...slot.state,
      selectedModel: selected.id,
    });
    if (slot.lastGood) {
      slot.lastGood = frozenState({
        ...slot.lastGood,
        selectedModel: selected.id,
      });
    }
    return chosen;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const slot of slots.values()) {
      slot.token += 1;
      slot.abortController?.abort();
      slot.abortController = undefined;
    }
  }

  return { state, load, reset, choose, dispose };
}

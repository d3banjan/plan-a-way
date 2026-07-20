import type { FrozenPriceEvidence } from './types';

interface Usage {
  inputTokens?: number;
  outputTokens?: number;
}

function isTokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function estimateCostUsd(
  price: FrozenPriceEvidence | undefined,
  usage?: Usage,
): number | undefined {
  if (
    !price
    || !usage
    || !isTokenCount(usage.inputTokens)
    || !isTokenCount(usage.outputTokens)
    || !isTokenCount(price.inputUsdPerMillion)
    || !isTokenCount(price.outputUsdPerMillion)
  ) {
    return undefined;
  }

  const estimate = (
    usage.inputTokens * price.inputUsdPerMillion
    + usage.outputTokens * price.outputUsdPerMillion
  ) / 1_000_000;
  return Number.isFinite(estimate) ? estimate : undefined;
}

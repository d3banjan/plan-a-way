import { buildSystemPrompt } from '../prompt';
import { OP_JSON_SCHEMA } from '../schema';
import type { DiscoveredModel, ModelDiscoveryOptions } from '../models/types';
import { nowMs, parseOps, type PlanOpts, type PlanRequest, type PlanResult, type Provider } from '../types';
import {
  providerDiscoveryFailure,
  redactSecret,
  redactSecretValue,
  requireDiscoveryKey,
  responseRecord,
} from './discovery';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(responseBody: UnknownRecord | undefined): string | undefined {
  const error = responseBody?.error;
  return isRecord(error) && typeof error.message === 'string' ? error.message : undefined;
}

function usageValue(
  responseBody: UnknownRecord | undefined,
  key: 'input_tokens' | 'output_tokens',
): number | undefined {
  const usage = responseBody?.usage;
  if (!isRecord(usage)) return undefined;
  return typeof usage[key] === 'number' ? usage[key] : undefined;
}

function extractRawContent(responseBody: UnknownRecord): string | null {
  if (!Array.isArray(responseBody.content)) return null;

  const text: string[] = [];
  for (const block of responseBody.content) {
    if (!isRecord(block)) return null;
    if (block.type !== 'text') continue;
    if (typeof block.text !== 'string') return null;
    text.push(block.text);
  }
  return text.join('');
}

function malformedCatalog(): Error {
  return new Error('malformed Anthropic model catalog response');
}

export const anthropicProvider: Provider = {
  id: 'anthropic',
  label: 'Claude (Anthropic)',
  fallbackModels: [
    'claude-haiku-4-5-20251001',
    'claude-sonnet-5',
    'claude-opus-4-8',
  ],

  async discoverModels(options: ModelDiscoveryOptions): Promise<DiscoveredModel[]> {
    const apiKey = requireDiscoveryKey(options.apiKey);
    const fetchImpl = options.fetchImpl ?? fetch;
    const baseUrl = 'https://api.anthropic.com/v1/models?limit=1000';
    const discovered: DiscoveredModel[] = [];
    const ids = new Set<string>();
    const cursors = new Set<string>();
    let url = baseUrl;

    try {
      while (true) {
        const response = await fetchImpl(url, {
          method: 'GET',
          signal: options.signal,
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
        });
        const page = await responseRecord(response, 'Anthropic', apiKey);
        if (!Array.isArray(page.data)) throw malformedCatalog();

        for (const value of page.data) {
          if (!isRecord(value) || typeof value.id !== 'string') continue;
          const id = value.id.trim();
          if (!id || ids.has(id)) continue;
          const displayName = typeof value.display_name === 'string'
            && value.display_name.trim()
            ? value.display_name.trim()
            : id;
          const createdAt = typeof value.created_at === 'string'
            && value.created_at.trim()
            ? value.created_at.trim()
            : undefined;

          ids.add(id);
          discovered.push({
            providerId: 'anthropic',
            id,
            displayName,
            ...(createdAt ? { createdAt } : {}),
            revision: id,
          });
        }

        if (typeof page.has_more !== 'boolean') throw malformedCatalog();
        if (!page.has_more) break;
        if (typeof page.last_id !== 'string' || !page.last_id.trim()) {
          throw malformedCatalog();
        }
        const cursor = page.last_id.trim();
        if (cursors.has(cursor)) {
          throw new Error('Anthropic: repeated cursor');
        }
        cursors.add(cursor);
        url = `${baseUrl}&after_id=${encodeURIComponent(cursor)}`;
      }
      return discovered;
    } catch (error) {
      throw providerDiscoveryFailure(error, 'Anthropic', apiKey);
    }
  },

  generationConfigEvidence() {
    return {
      endpoint: 'v1/messages',
      apiRevision: '2023-06-01',
      behaviorHeaders: {
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      responseFormat: 'json_schema',
      maxOutputTokens: 1024,
      temperature: 'provider-default/unknown',
      topP: 'provider-default/unknown',
      reasoning: 'provider-default/unknown',
      seed: 'unsupported',
    };
  },

  async plan(request: PlanRequest, options: PlanOpts): Promise<PlanResult> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const system = buildSystemPrompt(request.state, {
      fewShot: request.fewShot,
      now: request.now,
    });
    const body = {
      model: options.model,
      max_tokens: 1024,
      system,
      messages: request.messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
      output_config: {
        format: {
          type: 'json_schema',
          schema: OP_JSON_SCHEMA,
        },
      },
    };
    const startedAt = nowMs(options);
    const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': options.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    });
    const responseText = await response.text();
    const latencyMs = nowMs(options) - startedAt;
    let responseBody: UnknownRecord | undefined;
    try {
      const parsed: unknown = JSON.parse(responseText);
      if (isRecord(parsed)) responseBody = parsed;
    } catch {
      // A non-JSON error body is handled below without losing provider/status context.
    }

    if (!response.ok) {
      const detail = errorMessage(responseBody)
        ?? (response.statusText || responseText.trim() || 'request failed');
      throw new Error(
        `Anthropic ${response.status}: ${redactSecret(detail, options.apiKey)}`,
      );
    }

    const extractedRaw = responseBody ? extractRawContent(responseBody) : null;
    const originalRaw = extractedRaw ?? responseText;
    const parsedOps = extractedRaw === null
      ? {
          ops: [],
          shapeErrors: [
            {
              index: -1,
              op: 'response',
              message: 'Anthropic response content was malformed',
            },
          ],
        }
      : parseOps(originalRaw);
    const safeParsedOps = redactSecretValue(parsedOps, options.apiKey);
    const raw = redactSecret(originalRaw, options.apiKey);

    return {
      ops: safeParsedOps.ops,
      shapeErrors: safeParsedOps.shapeErrors,
      raw,
      request: redactSecretValue({ system, body }, options.apiKey),
      usage: {
        inputTokens: usageValue(responseBody, 'input_tokens'),
        outputTokens: usageValue(responseBody, 'output_tokens'),
      },
      latencyMs,
    };
  },
};

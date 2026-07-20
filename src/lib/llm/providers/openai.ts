import { buildSystemPrompt } from '../prompt';
import { OP_JSON_SCHEMA } from '../schema';
import type { DiscoveredModel, ModelDiscoveryOptions } from '../models/types';
import {
  nowMs,
  parseOps,
  type PlanOpts,
  type PlanRequest,
  type PlanResult,
  type Provider,
} from '../types';
import {
  isoFromUnixSeconds,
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
  key: 'prompt_tokens' | 'completion_tokens',
): number | undefined {
  const usage = responseBody?.usage;
  if (!isRecord(usage)) return undefined;
  return typeof usage[key] === 'number' ? usage[key] : undefined;
}

function extractRawContent(responseBody: UnknownRecord): string | null {
  if (!Array.isArray(responseBody.choices) || responseBody.choices.length === 0) return null;

  const choice = responseBody.choices[0];
  if (!isRecord(choice) || !isRecord(choice.message)) return null;
  return typeof choice.message.content === 'string' ? choice.message.content : null;
}

function malformedCatalog(): Error {
  return new Error('malformed OpenAI model catalog response');
}

export const openaiProvider: Provider = {
  id: 'openai',
  label: 'OpenAI',
  fallbackModels: [
    'gpt-5.6-luna',
    'gpt-5.6-terra',
    'gpt-5.6-sol',
    'gpt-5.4-nano',
  ],

  async discoverModels(options: ModelDiscoveryOptions): Promise<DiscoveredModel[]> {
    const apiKey = requireDiscoveryKey(options.apiKey);
    const fetchImpl = options.fetchImpl ?? fetch;

    try {
      const response = await fetchImpl('https://api.openai.com/v1/models', {
        method: 'GET',
        signal: options.signal,
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const catalog = await responseRecord(response, 'OpenAI', apiKey);
      if (!Array.isArray(catalog.data)) throw malformedCatalog();

      const discovered: DiscoveredModel[] = [];
      const ids = new Set<string>();
      for (const value of catalog.data) {
        if (!isRecord(value) || typeof value.id !== 'string') continue;
        const id = value.id.trim();
        if (!id || ids.has(id)) continue;
        const createdAt = Number.isInteger(value.created)
          ? isoFromUnixSeconds(value.created)
          : undefined;
        ids.add(id);
        discovered.push({
          providerId: 'openai',
          id,
          displayName: id,
          ...(createdAt ? { createdAt } : {}),
        });
      }
      return discovered;
    } catch (error) {
      throw providerDiscoveryFailure(error, 'OpenAI', apiKey);
    }
  },

  generationConfigEvidence() {
    return {
      endpoint: 'v1/chat/completions',
      apiRevision: 'v1',
      behaviorHeaders: {},
      responseFormat: 'json_schema',
      maxOutputTokens: 'provider-default/unknown',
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
      messages: [
        { role: 'system', content: system },
        ...request.messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'plan_ops',
          strict: true,
          schema: OP_JSON_SCHEMA,
        },
      },
    };
    const startedAt = nowMs(options);
    const response = await fetchImpl('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${options.apiKey}`,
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
      // Non-JSON bodies are handled by status or the response-level shape-error path.
    }

    if (!response.ok) {
      const detail = errorMessage(responseBody)
        ?? (response.statusText || responseText.trim() || 'request failed');
      throw new Error(
        `OpenAI ${response.status}: ${redactSecret(detail, options.apiKey)}`,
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
              message: 'OpenAI response content was malformed',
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
        inputTokens: usageValue(responseBody, 'prompt_tokens'),
        outputTokens: usageValue(responseBody, 'completion_tokens'),
      },
      latencyMs,
    };
  },
};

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
  finiteNonNegative,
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
  key: 'promptTokenCount' | 'candidatesTokenCount',
): number | undefined {
  const usage = responseBody?.usageMetadata;
  if (!isRecord(usage)) return undefined;
  return typeof usage[key] === 'number' ? usage[key] : undefined;
}

function extractRawContent(responseBody: UnknownRecord): string | null {
  if (!Array.isArray(responseBody.candidates) || responseBody.candidates.length === 0) {
    return null;
  }

  const candidate = responseBody.candidates[0];
  if (!isRecord(candidate) || !isRecord(candidate.content)) return null;
  if (!Array.isArray(candidate.content.parts) || candidate.content.parts.length === 0) return null;

  const text: string[] = [];
  for (const part of candidate.content.parts) {
    if (!isRecord(part) || typeof part.text !== 'string') return null;
    text.push(part.text);
  }
  return text.join('');
}

function malformedCatalog(): Error {
  return new Error('malformed Google model catalog response');
}

export const geminiProvider: Provider = {
  id: 'gemini',
  label: 'Gemini / Gemma (Google)',
  fallbackModels: [
    'gemma-4-26b-a4b-it',
    'gemma-4-31b-it',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash',
    'gemini-3.1-pro-preview',
  ],

  async discoverModels(options: ModelDiscoveryOptions): Promise<DiscoveredModel[]> {
    const apiKey = requireDiscoveryKey(options.apiKey);
    const fetchImpl = options.fetchImpl ?? fetch;
    const baseUrl = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000';
    const discovered: DiscoveredModel[] = [];
    const ids = new Set<string>();
    const pageTokens = new Set<string>();
    let url = baseUrl;

    try {
      while (true) {
        const response = await fetchImpl(url, {
          method: 'GET',
          signal: options.signal,
          headers: { 'x-goog-api-key': apiKey },
        });
        const page = await responseRecord(response, 'Google', apiKey);
        if (!Array.isArray(page.models)) throw malformedCatalog();

        for (const value of page.models) {
          if (!isRecord(value) || typeof value.name !== 'string') continue;
          const id = value.name.replace(/^models\//, '').trim();
          const methods = value.supportedGenerationMethods;
          if (
            !id
            || !Array.isArray(methods)
            || !methods.every((method) => typeof method === 'string')
            || !methods.includes('generateContent')
            || ids.has(id)
          ) continue;

          const displayName = typeof value.displayName === 'string'
            && value.displayName.trim()
            ? value.displayName.trim()
            : id;
          const revision = typeof value.version === 'string' && value.version.trim()
            ? value.version.trim()
            : undefined;
          const inputTokenLimit = finiteNonNegative(value.inputTokenLimit);
          const outputTokenLimit = finiteNonNegative(value.outputTokenLimit);

          ids.add(id);
          discovered.push({
            providerId: 'gemini',
            id,
            displayName,
            ...(revision ? { revision } : {}),
            ...(inputTokenLimit !== undefined ? { inputTokenLimit } : {}),
            ...(outputTokenLimit !== undefined ? { outputTokenLimit } : {}),
          });
        }

        if (page.nextPageToken === undefined || page.nextPageToken === null) break;
        if (typeof page.nextPageToken !== 'string') throw malformedCatalog();
        const pageToken = page.nextPageToken.trim();
        if (!pageToken) break;
        if (pageTokens.has(pageToken)) {
          throw new Error('Google: repeated page token');
        }
        pageTokens.add(pageToken);
        url = `${baseUrl}&pageToken=${encodeURIComponent(pageToken)}`;
      }
      return discovered;
    } catch (error) {
      throw providerDiscoveryFailure(error, 'Google', apiKey);
    }
  },

  generationConfigEvidence() {
    return {
      endpoint: 'models.generateContent',
      apiRevision: 'v1beta',
      behaviorHeaders: {},
      responseFormat: 'application/json + responseJsonSchema',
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
      systemInstruction: { parts: [{ text: system }] },
      contents: request.messages.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      })),
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: OP_JSON_SCHEMA,
      },
    };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;
    const startedAt = nowMs(options);
    const response = await fetchImpl(url, {
      method: 'POST',
      signal: options.signal,
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': options.apiKey,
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
        `Gemini ${response.status}: ${redactSecret(detail, options.apiKey)}`,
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
              message: 'Gemini response content was malformed',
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
        inputTokens: usageValue(responseBody, 'promptTokenCount'),
        outputTokens: usageValue(responseBody, 'candidatesTokenCount'),
      },
      latencyMs,
    };
  },
};

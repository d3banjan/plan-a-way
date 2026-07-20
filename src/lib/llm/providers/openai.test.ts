import { describe, expect, it, vi } from 'vitest';
import { OP_JSON_SCHEMA } from '../schema';
import type { PlanRequest } from '../types';
import { openaiProvider } from './openai';

const request: PlanRequest = {
  messages: [{ role: 'user', content: 'Delete the dentist' }],
  state: { events: [] },
};

function mockFetch(body: unknown, status = 200, statusText = '') {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
      new Response(JSON.stringify(body), {
        status,
        statusText,
        headers: { 'content-type': 'application/json' },
      }),
  );
}

function mockRawFetch(body: string, status: number, statusText = '') {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
      new Response(body, {
        status,
        statusText,
        headers: { 'content-type': 'text/plain' },
      }),
  );
}

describe('openaiProvider', () => {
  it('uses the planned identity and models', () => {
    expect(openaiProvider).toMatchObject({
      id: 'openai',
      label: 'OpenAI',
      fallbackModels: [
        'gpt-5.6-luna',
        'gpt-5.6-terra',
        'gpt-5.6-sol',
        'gpt-5.4-nano',
      ],
    });
    expect(openaiProvider).not.toHaveProperty('defaultModel');
    expect(openaiProvider).not.toHaveProperty('models');
    expect(openaiProvider.generationConfigEvidence('gpt-5.6-luna')).toEqual({
      endpoint: 'v1/chat/completions',
      apiRevision: 'v1',
      behaviorHeaders: {},
      responseFormat: 'json_schema',
      maxOutputTokens: 'provider-default/unknown',
      temperature: 'provider-default/unknown',
      topP: 'provider-default/unknown',
      reasoning: 'provider-default/unknown',
      seed: 'unsupported',
    });
  });

  it('rejects blank discovery keys before fetch', async () => {
    const fetchImpl = vi.fn();

    await expect(openaiProvider.discoverModels({
      apiKey: '  ',
      fetchImpl,
    })).rejects.toThrow(/key.*required/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('discovers and normalizes account-visible models with Bearer auth', async () => {
    const fetchImpl = mockFetch({
      data: [
        { id: 'gpt-5.6-luna', created: 1_721_260_800, owned_by: 'openai' },
        { id: ' gpt-5.6-terra ', created: 1_721_260_801 },
        { id: 'gpt-5.6-luna', created: 1 },
        { id: '' },
        { id: 42 },
        null,
      ],
    });
    const signal = new AbortController().signal;

    await expect(openaiProvider.discoverModels({
      apiKey: 'sk-models',
      fetchImpl,
      signal,
    })).resolves.toEqual([
      {
        providerId: 'openai',
        id: 'gpt-5.6-luna',
        displayName: 'gpt-5.6-luna',
        createdAt: '2024-07-18T00:00:00.000Z',
      },
      {
        providerId: 'openai',
        id: 'gpt-5.6-terra',
        displayName: 'gpt-5.6-terra',
        createdAt: '2024-07-18T00:00:01.000Z',
      },
    ]);

    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]).toEqual([
      'https://api.openai.com/v1/models',
      expect.objectContaining({
        method: 'GET',
        signal,
        headers: { Authorization: 'Bearer sk-models' },
      }),
    ]);
  });

  it('rejects malformed catalogs and redacts discovery failures', async () => {
    await expect(openaiProvider.discoverModels({
      apiKey: 'secret+/=',
      fetchImpl: mockFetch({ data: {} }),
    })).rejects.toThrow(/malformed.*OpenAI.*catalog/i);

    const fetchImpl = mockFetch({
      error: { message: `bad secret+/= ${encodeURIComponent('secret+/=')}` },
    }, 401);
    let thrown: unknown;
    try {
      await openaiProvider.discoverModels({ apiKey: 'secret+/=', fetchImpl });
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toContain('OpenAI 401');
    expect(String(thrown)).not.toContain('secret+/=');
    expect(String(thrown)).not.toContain(encodeURIComponent('secret+/='));
  });

  it('provider-labels discovery network failures', async () => {
    const key = 'secret+/=';
    const encodedKey = encodeURIComponent(key);
    const failure = new TypeError(`offline ${key} ${encodedKey}`);
    let thrown: unknown;
    try {
      await openaiProvider.discoverModels({
        apiKey: key,
        fetchImpl: vi.fn(async () => { throw failure; }),
      });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(String(thrown)).toMatch(/OpenAI.*offline/i);
    expect(String(thrown)).not.toContain(key);
    expect(String(thrown)).not.toContain(encodedKey);
    const cause = (thrown as Error & { cause?: unknown }).cause;
    expect(cause).toBeInstanceOf(Error);
    expect(cause).not.toBe(failure);
    expect(String(cause)).not.toContain(key);
    expect(String(cause)).not.toContain(encodedKey);

    const abort = new DOMException('cancelled', 'AbortError');
    await expect(openaiProvider.discoverModels({
      apiKey: 'network-key',
      fetchImpl: vi.fn(async () => { throw abort; }),
    })).rejects.toBe(abort);
  });

  it('sends the strict BYOK request and preserves parsed response metadata', async () => {
    const raw = JSON.stringify({ ops: [{ op: 'delete_event', target: 'dentist' }] });
    const fetchImpl = mockFetch({
      choices: [{ message: { content: raw } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
    const signal = new AbortController().signal;

    const result = await openaiProvider.plan(request, {
      apiKey: 'sk-oa',
      model: 'gpt-5.6-luna',
      fetchImpl,
      signal,
      now: 1000,
    });

    expect(result.ops).toEqual([{ op: 'delete_event', target: 'dentist' }]);
    expect(result.shapeErrors).toEqual([]);
    expect(result.raw).toBe(raw);
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5 });
    expect(result.latencyMs).toBe(0);

    const [url, init] = fetchImpl.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
      response_format: {
        type: string;
        json_schema: { name: string; strict: boolean; schema: unknown };
      };
    };

    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBe(signal);
    expect(headers).toEqual({
      'content-type': 'application/json',
      Authorization: 'Bearer sk-oa',
    });
    expect(body.model).toBe('gpt-5.6-luna');
    expect(body.messages[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('SANDBOX calendar'),
    });
    expect(body.messages.slice(1)).toEqual(request.messages);
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'plan_ops',
        strict: true,
        schema: OP_JSON_SCHEMA,
      },
    });
    expect(result.request).toEqual({ system: body.messages[0].content, body });
    expect(JSON.stringify(result.request)).not.toContain('sk-oa');
  });

  it('preserves AbortError identity when the generation body stream aborts', async () => {
    const abort = new DOMException('stream cancelled', 'AbortError');
    const response = new Response('');
    vi.spyOn(response, 'text').mockRejectedValue(abort);

    await expect(openaiProvider.plan(request, {
      apiKey: 'sk-oa',
      model: 'gpt-5.6-luna',
      fetchImpl: vi.fn(async () => response),
    })).rejects.toBe(abort);
  });

  it('includes generation response body time in latency', async () => {
    let clock = 100;
    const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const response = new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ ops: [] }) } }],
    }));
    const read = response.text.bind(response);
    vi.spyOn(response, 'text').mockImplementation(async () => {
      clock = 180;
      return read();
    });

    try {
      const result = await openaiProvider.plan(request, {
        apiKey: 'sk-oa',
        model: 'gpt-5.6-luna',
        fetchImpl: vi.fn(async () => response),
      });
      expect(result.latencyMs).toBe(80);
    } finally {
      dateNow.mockRestore();
    }
  });

  it('preserves valid ops and indexed shape errors from malformed 2xx model output', async () => {
    const raw = JSON.stringify({
      ops: [
        { op: 'delete_event', target: 'dentist', reason: null },
        { op: 'add_event' },
      ],
    });
    const fetchImpl = mockFetch({ choices: [{ message: { content: raw } }] });

    const result = await openaiProvider.plan(request, {
      apiKey: 'sk-oa',
      model: 'gpt-5.6-luna',
      fetchImpl,
    });

    expect(result.raw).toBe(raw);
    expect(result.ops).toEqual([{ op: 'delete_event', target: 'dentist' }]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: 1, op: 'add_event' }),
    ]);
    expect(result.request.body).toBeDefined();
  });

  it.each([
    { choices: {} },
    { choices: [null] },
    { choices: [{ message: { content: 42 } }] },
  ])('preserves malformed 2xx OpenAI envelopes as shape errors', async (responseBody) => {
    const fetchImpl = mockFetch(responseBody);

    const result = await openaiProvider.plan(request, {
      apiKey: 'sk-oa',
      model: 'gpt-5.6-luna',
      fetchImpl,
    });

    expect(result.raw).toContain('choices');
    expect(result.ops).toEqual([]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: -1, op: 'response' }),
    ]);
    expect(JSON.stringify(result.request)).not.toContain('sk-oa');
  });

  it('preserves malformed non-JSON 2xx output as a shape error', async () => {
    const fetchImpl = mockRawFetch('not-json', 200);

    const result = await openaiProvider.plan(request, {
      apiKey: 'sk-oa',
      model: 'gpt-5.6-luna',
      fetchImpl,
    });

    expect(result.raw).toBe('not-json');
    expect(result.ops).toEqual([]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: -1, op: 'response' }),
    ]);
  });

  it('parses before redacting raw and encoded key echoes from successful raw evidence', async () => {
    const apiKey = 'secret+/=';
    const encodedKey = encodeURIComponent(apiKey);
    const raw = JSON.stringify({
      ops: [
        { op: 'delete_event', target: apiKey, reason: encodedKey },
        { op: 'delete_event', target: 'safe target', [apiKey]: true },
      ],
    });
    const fetchImpl = mockFetch({ choices: [{ message: { content: raw } }] });

    const result = await openaiProvider.plan({
      ...request,
      messages: [{ role: 'user', content: `keep ${apiKey} ${encodedKey} private` }],
    }, {
      apiKey,
      model: 'gpt-5.6-luna',
      fetchImpl,
    });

    expect(result.ops).toEqual([
      { op: 'delete_event', target: '[redacted]', reason: '[redacted]' },
    ]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({
        index: 1,
        message: expect.stringContaining('[redacted]'),
      }),
    ]);
    expect(JSON.stringify(result.ops)).not.toContain(apiKey);
    expect(JSON.stringify(result.shapeErrors)).not.toContain(apiKey);
    expect(result.raw).toContain('[redacted]');
    expect(result.raw).not.toContain(apiKey);
    expect(result.raw).not.toContain(encodedKey);
    expect(JSON.stringify(result.request)).not.toContain(apiKey);
    expect(JSON.stringify(result.request)).not.toContain(encodedKey);
  });

  it('throws helpful key-safe errors for every non-2xx body form', async () => {
    const failures = [
      { fetchImpl: mockFetch({ error: { message: 'bad key' } }, 401), status: 401 },
      { fetchImpl: mockRawFetch('rate limited', 429), status: 429 },
      { fetchImpl: mockRawFetch('<html>bad gateway</html>', 502, 'Bad Gateway'), status: 502 },
      { fetchImpl: mockRawFetch('{broken', 503), status: 503 },
      { fetchImpl: mockRawFetch('', 504), status: 504 },
    ];

    for (const { fetchImpl, status } of failures) {
      let thrown: unknown;
      try {
        await openaiProvider.plan(request, {
          apiKey: 'secret-openai-key',
          model: 'gpt-5.6-luna',
          fetchImpl,
        });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(Error);
      expect(String(thrown)).toContain(`OpenAI ${status}`);
      expect(String(thrown)).not.toContain('secret-openai-key');
    }
  });
});

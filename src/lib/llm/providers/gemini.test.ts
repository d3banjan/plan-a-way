import { describe, expect, it, vi } from 'vitest';
import { OP_JSON_SCHEMA } from '../schema';
import type { PlanRequest } from '../types';
import { geminiProvider } from './gemini';
import { getProvider, PROVIDERS } from './index';

const request: PlanRequest = {
  messages: [
    { role: 'user', content: 'Add dentist at 9am for 30 minutes' },
    { role: 'assistant', content: 'I will draft that change.' },
  ],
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

function responseWith(raw: string) {
  return {
    candidates: [{ content: { parts: [{ text: raw }] } }],
    usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 12 },
  };
}

describe('geminiProvider', () => {
  it('uses the planned Gemini/Gemma identity and models', () => {
    expect(geminiProvider).toMatchObject({
      id: 'gemini',
      label: 'Gemini / Gemma (Google)',
      fallbackModels: [
        'gemma-4-26b-a4b-it',
        'gemma-4-31b-it',
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.1-pro-preview',
      ],
    });
    expect(geminiProvider).not.toHaveProperty('defaultModel');
    expect(geminiProvider).not.toHaveProperty('models');
    expect(geminiProvider.generationConfigEvidence('gemini-3.1-flash-lite'))
      .toEqual({
        endpoint: 'models.generateContent',
        apiRevision: 'v1beta',
        behaviorHeaders: {},
        responseFormat: 'application/json + responseJsonSchema',
        maxOutputTokens: 'provider-default/unknown',
        temperature: 'provider-default/unknown',
        topP: 'provider-default/unknown',
        reasoning: 'provider-default/unknown',
        seed: 'unsupported',
      });
  });

  it('rejects blank discovery keys before fetch', async () => {
    const fetchImpl = vi.fn();
    await expect(geminiProvider.discoverModels({
      apiKey: '  ',
      fetchImpl,
    })).rejects.toThrow(/key.*required/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('discovers every Google page with header auth and generateContent filtering', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        models: [
          {
            name: 'models/gemma-4-26b-a4b-it',
            displayName: 'Gemma 4 26B',
            version: '001',
            inputTokenLimit: 32_768,
            outputTokenLimit: 8_192,
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/embedding-only',
            displayName: 'Embedding only',
            supportedGenerationMethods: ['embedContent'],
          },
          { name: 42, supportedGenerationMethods: ['generateContent'] },
        ],
        nextPageToken: 'next+/=',
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        models: [
          {
            name: 'models/gemini-3.1-flash-lite',
            displayName: 'Gemini 3.1 Flash-Lite',
            version: '3.1',
            inputTokenLimit: 1_000_000,
            outputTokenLimit: 65_536,
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemma-4-26b-a4b-it',
            displayName: 'duplicate',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      })));
    const signal = new AbortController().signal;

    await expect(geminiProvider.discoverModels({
      apiKey: 'google-key',
      fetchImpl,
      signal,
    })).resolves.toEqual([
      {
        providerId: 'gemini',
        id: 'gemma-4-26b-a4b-it',
        displayName: 'Gemma 4 26B',
        revision: '001',
        inputTokenLimit: 32_768,
        outputTokenLimit: 8_192,
      },
      {
        providerId: 'gemini',
        id: 'gemini-3.1-flash-lite',
        displayName: 'Gemini 3.1 Flash-Lite',
        revision: '3.1',
        inputTokenLimit: 1_000_000,
        outputTokenLimit: 65_536,
      },
    ]);

    expect(fetchImpl).toHaveBeenNthCalledWith(
      1,
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
      expect.objectContaining({
        method: 'GET',
        signal,
        headers: { 'x-goog-api-key': 'google-key' },
      }),
    );
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=next%2B%2F%3D',
      expect.objectContaining({ signal }),
    );
    for (const [url] of fetchImpl.mock.calls) {
      expect(String(url)).not.toMatch(/[?&]key=/);
      expect(String(url)).not.toContain('google-key');
    }
  });

  it('rejects repeated page tokens and malformed later pages atomically', async () => {
    const repeated = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        models: [],
        nextPageToken: 'same',
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        models: [],
        nextPageToken: 'same',
      })));
    await expect(geminiProvider.discoverModels({
      apiKey: 'key',
      fetchImpl: repeated,
    })).rejects.toThrow(/repeated.*(page token|cursor)/i);

    const malformedLater = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        models: [{
          name: 'models/gemini-3.1-flash-lite',
          supportedGenerationMethods: ['generateContent'],
        }],
        nextPageToken: 'next',
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ models: {} })));
    await expect(geminiProvider.discoverModels({
      apiKey: 'key',
      fetchImpl: malformedLater,
    })).rejects.toThrow(/malformed.*catalog/i);
  });

  it('provider-labels network and redacted authentication discovery failures', async () => {
    const key = 'secret+/=';
    const encodedKey = encodeURIComponent(key);
    const failure = new TypeError(`offline ${key} ${encodedKey}`);
    let networkThrown: unknown;
    try {
      await geminiProvider.discoverModels({
        apiKey: key,
        fetchImpl: vi.fn(async () => { throw failure; }),
      });
    } catch (error) {
      networkThrown = error;
    }
    expect(networkThrown).toBeInstanceOf(Error);
    expect(String(networkThrown)).toMatch(/(Google|Gemini).*offline/i);
    expect(String(networkThrown)).not.toContain(key);
    expect(String(networkThrown)).not.toContain(encodedKey);
    const cause = (networkThrown as Error & { cause?: unknown }).cause;
    expect(cause).toBeInstanceOf(Error);
    expect(cause).not.toBe(failure);
    expect(String(cause)).not.toContain(key);
    expect(String(cause)).not.toContain(encodedKey);

    const abort = new DOMException('cancelled', 'AbortError');
    await expect(geminiProvider.discoverModels({
      apiKey: 'network-key',
      fetchImpl: vi.fn(async () => { throw abort; }),
    })).rejects.toBe(abort);

    const fetchImpl = mockFetch({
      error: { message: `bad ${key} ${encodeURIComponent(key)}` },
    }, 401);
    let thrown: unknown;
    try {
      await geminiProvider.discoverModels({ apiKey: key, fetchImpl });
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toMatch(/(Google|Gemini) 401/);
    expect(String(thrown)).not.toContain(key);
    expect(String(thrown)).not.toContain(encodeURIComponent(key));
  });

  it('uses native generateContent, header-only key placement, and the exact shared schema', async () => {
    const raw = JSON.stringify({
      ops: [
        {
          op: 'add_event',
          title: 'Dentist',
          start: '2026-07-18T09:00:00',
          end: '2026-07-18T09:30:00',
          emoji: '🦷',
        },
      ],
    });
    const fetchImpl = mockFetch(responseWith(raw));
    const signal = new AbortController().signal;

    const result = await geminiProvider.plan(request, {
      apiKey: 'key+/=?',
      model: 'gemini-3.1-flash-lite',
      fetchImpl,
      signal,
      now: 1000,
    });

    expect(result.ops[0]).toMatchObject({ op: 'add_event', title: 'Dentist' });
    expect(result.shapeErrors).toEqual([]);
    expect(result.raw).toBe(raw);
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 12 });
    expect(result.latencyMs).toBe(0);

    const [url, init] = fetchImpl.mock.calls[0];
    const body = JSON.parse(String(init?.body)) as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      generationConfig: { responseMimeType: string; responseJsonSchema: unknown };
    };

    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
    );
    expect(url).not.toContain('/openai/');
    expect(url).not.toMatch(/interactions|agents/i);
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBe(signal);
    expect(init?.headers).toEqual({
      'content-type': 'application/json',
      'x-goog-api-key': 'key+/=?',
    });
    expect(body.systemInstruction.parts[0].text).toContain('SANDBOX calendar');
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: request.messages[0].content }] },
      { role: 'model', parts: [{ text: request.messages[1].content }] },
    ]);
    expect(body.generationConfig).toEqual({
      responseMimeType: 'application/json',
      responseJsonSchema: OP_JSON_SCHEMA,
    });
    expect(result.request).toEqual({
      system: body.systemInstruction.parts[0].text,
      body,
    });
    expect(JSON.stringify(body)).not.toContain('key+/=?');
    expect(JSON.stringify(result.request)).not.toContain('key+/=?');
  });

  it('preserves AbortError identity when the generation body stream aborts', async () => {
    const abort = new DOMException('stream cancelled', 'AbortError');
    const response = new Response('');
    vi.spyOn(response, 'text').mockRejectedValue(abort);

    await expect(geminiProvider.plan(request, {
      apiKey: 'key',
      model: 'gemini-3.1-flash-lite',
      fetchImpl: vi.fn(async () => response),
    })).rejects.toBe(abort);
  });

  it('includes generation response body time in latency', async () => {
    let clock = 100;
    const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const response = new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ text: JSON.stringify({ ops: [] }) }],
        },
      }],
    }));
    const read = response.text.bind(response);
    vi.spyOn(response, 'text').mockImplementation(async () => {
      clock = 180;
      return read();
    });

    try {
      const result = await geminiProvider.plan(request, {
        apiKey: 'key',
        model: 'gemini-3.1-flash-lite',
        fetchImpl: vi.fn(async () => response),
      });
      expect(result.latencyMs).toBe(80);
    } finally {
      dateNow.mockRestore();
    }
  });

  it('keeps runtime shape errors authoritative for compatible Gemini output', async () => {
    const raw = JSON.stringify({
      ops: [
        { op: 'delete_event', target: 'Dentist', reason: null },
        { op: 'add_event' },
      ],
    });
    const fetchImpl = mockFetch(responseWith(raw));

    const result = await geminiProvider.plan(request, {
      apiKey: 'gemini-key',
      model: 'gemini-3.1-flash-lite',
      fetchImpl,
    });

    const [, init] = fetchImpl.mock.calls[0];
    const body = JSON.parse(String(init?.body)) as {
      generationConfig: { responseJsonSchema: unknown };
    };
    expect(body.generationConfig.responseJsonSchema).toEqual(OP_JSON_SCHEMA);
    expect(result.ops).toEqual([{ op: 'delete_event', target: 'Dentist' }]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: 1, op: 'add_event' }),
    ]);
  });

  it('parses original model text but redacts raw and encoded key echoes from stored raw', async () => {
    const apiKey = 'AIza+/=?';
    const encodedKey = encodeURIComponent(apiKey);
    const modelText = JSON.stringify({
      ops: [
        {
          op: 'delete_event',
          target: apiKey,
          reason: encodedKey,
        },
        {
          op: 'delete_event',
          target: 'safe target',
          [apiKey]: true,
        },
      ],
    });
    const fetchImpl = mockFetch(responseWith(modelText));

    const result = await geminiProvider.plan({
      ...request,
      messages: [{ role: 'user', content: `keep ${apiKey} ${encodedKey} private` }],
    }, {
      apiKey,
      model: 'gemini-3.1-flash-lite',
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
    expect(result.raw).not.toContain(apiKey);
    expect(result.raw).not.toContain(encodedKey);
    expect(result.raw).toContain('[redacted]');
    expect(JSON.stringify(result.request)).not.toContain(apiKey);
    expect(JSON.stringify(result.request)).not.toContain(encodedKey);
  });

  it('redacts raw and encoded key echoes from stored malformed 2xx envelope text', async () => {
    const apiKey = 'AIza+/=?';
    const encodedKey = encodeURIComponent(apiKey);
    const fetchImpl = mockRawFetch(
      `malformed response echoed ${apiKey} and ${encodedKey}`,
      200,
    );

    const result = await geminiProvider.plan(request, {
      apiKey,
      model: 'gemini-3.1-flash-lite',
      fetchImpl,
    });

    expect(result.ops).toEqual([]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: -1, op: 'response' }),
    ]);
    expect(result.raw).not.toContain(apiKey);
    expect(result.raw).not.toContain(encodedKey);
    expect(result.raw).toContain('[redacted]');
  });

  it.each([
    { candidates: {} },
    { candidates: [null] },
    { candidates: [{ content: { parts: {} } }] },
    { candidates: [{ content: { parts: [null] } }] },
    { candidates: [{ content: { parts: [{ text: 42 }] } }] },
  ])('preserves malformed 2xx Gemini envelopes as shape errors', async (responseBody) => {
    const fetchImpl = mockFetch(responseBody);

    const result = await geminiProvider.plan(request, {
      apiKey: 'gemini-key',
      model: 'gemini-3.1-flash-lite',
      fetchImpl,
    });

    expect(result.raw).toContain('candidates');
    expect(result.ops).toEqual([]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: -1, op: 'response' }),
    ]);
    expect(JSON.stringify(result.request)).not.toContain('gemini-key');
  });

  it('preserves malformed non-JSON 2xx output as a shape error', async () => {
    const fetchImpl = mockRawFetch('not-json', 200);

    const result = await geminiProvider.plan(request, {
      apiKey: 'gemini-key',
      model: 'gemini-3.1-flash-lite',
      fetchImpl,
    });

    expect(result.raw).toBe('not-json');
    expect(result.ops).toEqual([]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: -1, op: 'response' }),
    ]);
  });

  it('throws helpful key-safe errors for every non-2xx body form', async () => {
    const failures = [
      { fetchImpl: mockFetch({ error: { message: 'bad key' } }, 400), status: 400 },
      { fetchImpl: mockRawFetch('quota exceeded', 429), status: 429 },
      { fetchImpl: mockRawFetch('<html>bad gateway</html>', 502, 'Bad Gateway'), status: 502 },
      { fetchImpl: mockRawFetch('{broken', 503), status: 503 },
      { fetchImpl: mockRawFetch('', 504), status: 504 },
    ];

    for (const { fetchImpl, status } of failures) {
      let thrown: unknown;
      try {
        await geminiProvider.plan(request, {
          apiKey: 'secret-gemini-key',
          model: 'gemini-3.1-flash-lite',
          fetchImpl,
        });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(Error);
      expect(String(thrown)).toContain(`Gemini ${status}`);
      expect(String(thrown)).not.toContain('secret-gemini-key');
    }
  });
});

describe('provider registry', () => {
  it('exposes and resolves all three providers', () => {
    expect(Object.keys(PROVIDERS).sort()).toEqual(['anthropic', 'gemini', 'openai']);
    expect(getProvider('anthropic').id).toBe('anthropic');
    expect(getProvider('openai').id).toBe('openai');
    expect(getProvider('gemini').id).toBe('gemini');
  });

  it('rejects an unknown provider at runtime', () => {
    expect(() => getProvider('other' as never)).toThrow(/unknown provider/i);
  });
});

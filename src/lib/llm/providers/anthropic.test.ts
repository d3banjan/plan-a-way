import { describe, expect, it, vi } from 'vitest';
import { anthropicProvider } from './anthropic';
import { parseOps, type PlanRequest } from '../types';

const request: PlanRequest = {
  messages: [{ role: 'user', content: 'Block 2pm to 3pm for deep work' }],
  state: { events: [] },
};

function mockFetch(body: unknown, status = 200) {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );
}

function mockRawFetch(body: string, status: number, statusText = '') {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
      new Response(body, { status, statusText, headers: { 'content-type': 'text/plain' } }),
  );
}

describe('parseOps', () => {
  it('extracts an ops object from fenced model text', () => {
    expect(
      parseOps(
        'Result:\n```json\n{"ops":[{"op":"delete_event","target":"old meeting"}]}\n```',
      ),
    ).toEqual({
      ops: [{ op: 'delete_event', target: 'old meeting' }],
      shapeErrors: [],
    });
  });

  it('returns an envelope shape error when the ops array is missing', () => {
    expect(parseOps('{"message":"missing"}')).toEqual({
      ops: [],
      shapeErrors: [
        expect.objectContaining({ index: -1, op: 'response' }),
      ],
    });
  });

  it('rejects incomplete payloads, unknown verbs, and unknown properties', () => {
    const parsed = parseOps(JSON.stringify({
      ops: [
        { op: 'add_event' },
        { op: 'delete_event' },
        { op: 'block_time', label: 'Focus', start: '2026-07-18T10:00:00' },
        { op: 'teleport_event', target: 'Lunch' },
        { op: 'delete_event', target: 'Lunch', force: true },
      ],
    }));

    expect(parsed.ops).toEqual([]);
    expect(parsed.shapeErrors.map((error) => ({ index: error.index, op: error.op }))).toEqual([
      { index: 0, op: 'add_event' },
      { index: 1, op: 'delete_event' },
      { index: 2, op: 'block_time' },
      { index: 3, op: 'teleport_event' },
      { index: 4, op: 'delete_event' },
    ]);
  });

  it('accepts only full, start-only, or anchored move alternatives', () => {
    const parsed = parseOps(JSON.stringify({
      ops: [
        {
          op: 'move_event',
          target: 'Lunch',
          start: '2026-07-18T14:00:00',
          end: '2026-07-18T15:00:00',
          anchor: null,
          reason: null,
        },
        {
          op: 'move_event',
          target: 'Lunch',
          start: '2026-07-18T14:00:00',
          end: null,
          anchor: null,
          reason: null,
        },
        {
          op: 'move_event',
          target: 'Lunch',
          start: null,
          end: null,
          anchor: { relation: 'after', ref: 'Dentist', bufferMin: null },
          reason: null,
        },
        { op: 'move_event', target: 'Lunch' },
        { op: 'move_event', target: 'Lunch', end: '2026-07-18T15:00:00' },
        {
          op: 'move_event',
          target: 'Lunch',
          start: '2026-07-18T14:00:00',
          anchor: { relation: 'after', ref: 'Dentist' },
        },
      ],
    }));

    expect(parsed.ops).toEqual([
      {
        op: 'move_event',
        target: 'Lunch',
        start: '2026-07-18T14:00:00',
        end: '2026-07-18T15:00:00',
      },
      { op: 'move_event', target: 'Lunch', start: '2026-07-18T14:00:00' },
      {
        op: 'move_event',
        target: 'Lunch',
        anchor: { relation: 'after', ref: 'Dentist' },
      },
    ]);
    expect(parsed.shapeErrors.map((error) => error.index)).toEqual([3, 4, 5]);
  });

  it('requires exactly one valid ref or time in note anchors', () => {
    const parsed = parseOps(JSON.stringify({
      ops: [
        {
          op: 'add_note',
          text: 'Bring slides',
          anchor: { relation: 'before', ref: 'Review', time: null },
          emoji: null,
          reason: null,
        },
        {
          op: 'add_note',
          text: 'Send recap',
          anchor: { relation: 'at', ref: null, time: '2026-07-18T17:00:00' },
          emoji: null,
          reason: null,
        },
        { op: 'add_note', text: 'Neither', anchor: { relation: 'at' } },
        {
          op: 'add_note',
          text: 'Both',
          anchor: { relation: 'at', ref: 'Review', time: '2026-07-18T17:00:00' },
        },
        {
          op: 'add_note',
          text: 'Bad relation',
          anchor: { relation: 'during', ref: 'Review' },
        },
      ],
    }));

    expect(parsed.ops).toEqual([
      {
        op: 'add_note',
        text: 'Bring slides',
        anchor: { relation: 'before', ref: 'Review' },
      },
      {
        op: 'add_note',
        text: 'Send recap',
        anchor: { relation: 'at', time: '2026-07-18T17:00:00' },
      },
    ]);
    expect(parsed.shapeErrors.map((error) => error.index)).toEqual([2, 3, 4]);
  });

  it('preserves valid ops and indexed errors from a mixed array', () => {
    const parsed = parseOps(JSON.stringify({
      ops: [
        { op: 'delete_event', target: 'Dentist', reason: null },
        { op: 'add_event' },
        {
          op: 'block_time',
          label: 'Focus',
          start: '2026-07-18T10:00:00',
          end: '2026-07-18T11:00:00',
          emoji: null,
          reason: null,
        },
        { op: 'delete_event', target: 'Lunch', unexpected: true },
      ],
    }));

    expect(parsed.ops).toEqual([
      { op: 'delete_event', target: 'Dentist' },
      {
        op: 'block_time',
        label: 'Focus',
        start: '2026-07-18T10:00:00',
        end: '2026-07-18T11:00:00',
      },
    ]);
    expect(parsed.shapeErrors).toEqual([
      expect.objectContaining({ index: 1, op: 'add_event' }),
      expect.objectContaining({ index: 3, op: 'delete_event' }),
    ]);
  });
});

describe('anthropicProvider', () => {
  it('uses the planned identity, fallback models, and generation evidence', () => {
    expect(anthropicProvider).toMatchObject({
      id: 'anthropic',
      label: 'Claude (Anthropic)',
      fallbackModels: [
        'claude-haiku-4-5-20251001',
        'claude-sonnet-5',
        'claude-opus-4-8',
      ],
    });
    expect(anthropicProvider).not.toHaveProperty('defaultModel');
    expect(anthropicProvider).not.toHaveProperty('models');
    expect(anthropicProvider.generationConfigEvidence('claude-sonnet-5')).toEqual({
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
    });
  });

  it('rejects blank discovery keys before fetch', async () => {
    const fetchImpl = vi.fn();
    await expect(anthropicProvider.discoverModels({
      apiKey: '\n ',
      fetchImpl,
    })).rejects.toThrow(/key.*required/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('discovers every Anthropic page with required browser headers', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [
          {
            id: 'claude-haiku-4-5-20251001',
            display_name: 'Claude Haiku 4.5',
            created_at: '2025-10-01T00:00:00Z',
          },
          { id: '', display_name: 'blank' },
        ],
        has_more: true,
        last_id: 'claude-haiku-4-5-20251001',
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [
          {
            id: 'claude-sonnet-5',
            display_name: 'Claude Sonnet 5',
            created_at: '2026-07-01T00:00:00Z',
          },
          {
            id: 'claude-haiku-4-5-20251001',
            display_name: 'duplicate',
          },
        ],
        has_more: false,
        last_id: 'claude-sonnet-5',
      })));
    const signal = new AbortController().signal;

    await expect(anthropicProvider.discoverModels({
      apiKey: 'anthropic-key',
      fetchImpl,
      signal,
    })).resolves.toEqual([
      {
        providerId: 'anthropic',
        id: 'claude-haiku-4-5-20251001',
        displayName: 'Claude Haiku 4.5',
        createdAt: '2025-10-01T00:00:00Z',
        revision: 'claude-haiku-4-5-20251001',
      },
      {
        providerId: 'anthropic',
        id: 'claude-sonnet-5',
        displayName: 'Claude Sonnet 5',
        createdAt: '2026-07-01T00:00:00Z',
        revision: 'claude-sonnet-5',
      },
    ]);

    expect(fetchImpl).toHaveBeenNthCalledWith(
      1,
      'https://api.anthropic.com/v1/models?limit=1000',
      expect.objectContaining({
        method: 'GET',
        signal,
        headers: {
          'x-api-key': 'anthropic-key',
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
      }),
    );
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      'https://api.anthropic.com/v1/models?limit=1000&after_id=claude-haiku-4-5-20251001',
      expect.objectContaining({ signal }),
    );
  });

  it('rejects repeated cursors and malformed later pages without partial data', async () => {
    const repeated = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [],
        has_more: true,
        last_id: 'same',
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [],
        has_more: true,
        last_id: 'same',
      })));
    await expect(anthropicProvider.discoverModels({
      apiKey: 'key',
      fetchImpl: repeated,
    })).rejects.toThrow(/repeated.*cursor/i);
    expect(repeated).toHaveBeenCalledTimes(2);

    const malformedLater = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ id: 'claude-haiku-4-5-20251001' }],
        has_more: true,
        last_id: 'next',
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {},
        has_more: false,
      })));
    await expect(anthropicProvider.discoverModels({
      apiKey: 'key',
      fetchImpl: malformedLater,
    })).rejects.toThrow(/malformed.*catalog/i);

    await expect(anthropicProvider.discoverModels({
      apiKey: 'key',
      fetchImpl: mockFetch({
        data: [{ id: 'claude-haiku-4-5-20251001' }],
        has_more: 'true',
        last_id: 'next',
      }),
    })).rejects.toThrow(/malformed.*catalog/i);
  });

  it('provider-labels network and redacted authentication discovery failures', async () => {
    const key = 'secret+/=';
    const encodedKey = encodeURIComponent(key);
    const failure = new TypeError(`offline ${key} ${encodedKey}`);
    let networkThrown: unknown;
    try {
      await anthropicProvider.discoverModels({
        apiKey: key,
        fetchImpl: vi.fn(async () => { throw failure; }),
      });
    } catch (error) {
      networkThrown = error;
    }
    expect(networkThrown).toBeInstanceOf(Error);
    expect(String(networkThrown)).toMatch(/Anthropic.*offline/i);
    expect(String(networkThrown)).not.toContain(key);
    expect(String(networkThrown)).not.toContain(encodedKey);
    const cause = (networkThrown as Error & { cause?: unknown }).cause;
    expect(cause).toBeInstanceOf(Error);
    expect(cause).not.toBe(failure);
    expect(String(cause)).not.toContain(key);
    expect(String(cause)).not.toContain(encodedKey);

    const abort = new DOMException('cancelled', 'AbortError');
    await expect(anthropicProvider.discoverModels({
      apiKey: 'network-key',
      fetchImpl: vi.fn(async () => { throw abort; }),
    })).rejects.toBe(abort);

    const fetchImpl = mockFetch({
      error: { message: `bad ${key} ${encodeURIComponent(key)}` },
    }, 403);
    let thrown: unknown;
    try {
      await anthropicProvider.discoverModels({ apiKey: key, fetchImpl });
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toContain('Anthropic 403');
    expect(String(thrown)).not.toContain(key);
    expect(String(thrown)).not.toContain(encodeURIComponent(key));
  });

  it('sends the Anthropic BYOK request and parses structured ops', async () => {
    const fetchImpl = mockFetch({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            ops: [
              {
                op: 'block_time',
                label: 'deep work',
                start: '2026-07-18T14:00:00',
                end: '2026-07-18T15:00:00',
                emoji: '💻',
              },
            ],
          }),
        },
      ],
      usage: { input_tokens: 42, output_tokens: 17 },
    });
    const signal = new AbortController().signal;

    const result = await anthropicProvider.plan(request, {
      apiKey: 'sk-test',
      model: 'claude-opus-4-8',
      fetchImpl,
      signal,
      now: 1000,
    });

    expect(result.ops).toHaveLength(1);
    expect(result.ops[0]).toMatchObject({ op: 'block_time', label: 'deep work' });
    expect(result.shapeErrors).toEqual([]);
    expect(result.usage).toMatchObject({ inputTokens: 42, outputTokens: 17 });
    expect(result.latencyMs).toBe(0);
    expect(result.raw).toContain('block_time');

    const [url, init] = fetchImpl.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      messages: unknown[];
      output_config: { format: { type: string; schema: unknown } };
    };
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBe(signal);
    expect(headers).toMatchObject({
      'content-type': 'application/json',
      'x-api-key': 'sk-test',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
    expect(body.model).toBe('claude-opus-4-8');
    expect(body.messages).toEqual(request.messages);
    expect(body.output_config.format).toMatchObject({ type: 'json_schema' });
    expect(body.output_config.format.schema).toMatchObject({ required: ['ops'] });
    expect(result.request.body).toEqual(body);
    expect(result.request.system).toContain('SANDBOX calendar');
    expect(JSON.stringify(result.request)).not.toContain('sk-test');
  });

  it('preserves AbortError identity when the generation body stream aborts', async () => {
    const abort = new DOMException('stream cancelled', 'AbortError');
    const response = new Response('');
    vi.spyOn(response, 'text').mockRejectedValue(abort);

    await expect(anthropicProvider.plan(request, {
      apiKey: 'key',
      model: 'claude-haiku-4-5-20251001',
      fetchImpl: vi.fn(async () => response),
    })).rejects.toBe(abort);
  });

  it('includes generation response body time in latency', async () => {
    let clock = 100;
    const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const response = new Response(JSON.stringify({
      content: [{
        type: 'text',
        text: JSON.stringify({ ops: [] }),
      }],
    }));
    const read = response.text.bind(response);
    vi.spyOn(response, 'text').mockImplementation(async () => {
      clock = 180;
      return read();
    });

    try {
      const result = await anthropicProvider.plan(request, {
        apiKey: 'key',
        model: 'claude-haiku-4-5-20251001',
        fetchImpl: vi.fn(async () => response),
      });
      expect(result.latencyMs).toBe(80);
    } finally {
      dateNow.mockRestore();
    }
  });

  it('preserves valid ops and indexed shape errors from a malformed 2xx payload', async () => {
    const raw = JSON.stringify({
      ops: [
        { op: 'delete_event', target: 'Dentist', reason: null },
        { op: 'add_event' },
      ],
    });
    const fetchImpl = mockFetch({ content: [{ type: 'text', text: raw }] });

    const result = await anthropicProvider.plan(request, {
      apiKey: 'sk-test',
      model: 'claude-opus-4-8',
      fetchImpl,
    });

    expect(result.raw).toBe(raw);
    expect(result.ops).toEqual([{ op: 'delete_event', target: 'Dentist' }]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: 1, op: 'add_event' }),
    ]);
    expect(result.request.body).toBeDefined();
    expect(result.request.system).toContain('SANDBOX calendar');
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
    const fetchImpl = mockFetch({ content: [{ type: 'text', text: raw }] });

    const result = await anthropicProvider.plan({
      ...request,
      messages: [{ role: 'user', content: `keep ${apiKey} ${encodedKey} private` }],
    }, {
      apiKey,
      model: 'claude-haiku-4-5-20251001',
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

  it.each([
    { content: {} },
    { content: [null] },
  ])('preserves malformed 2xx provider envelopes as shape errors', async (responseBody) => {
    const fetchImpl = mockFetch(responseBody);

    const result = await anthropicProvider.plan(request, {
      apiKey: 'sk-test',
      model: 'claude-opus-4-8',
      fetchImpl,
    });

    expect(result.raw).toContain('content');
    expect(result.ops).toEqual([]);
    expect(result.shapeErrors).toEqual([
      expect.objectContaining({ index: -1, op: 'response' }),
    ]);
    expect(result.request.body).toBeDefined();
  });

  it('throws a helpful error on non-200', async () => {
    const fetchImpl = mockFetch({ error: { message: 'invalid x-api-key' } }, 401);

    await expect(
      anthropicProvider.plan(request, {
        apiKey: 'bad',
        model: 'claude-opus-4-8',
        fetchImpl,
      }),
    ).rejects.toThrow(/401|invalid/i);
  });

  it('preserves provider and status for malformed and empty non-200 bodies', async () => {
    const failures = [
      {
        fetchImpl: mockRawFetch('upstream exploded', 502),
        expected: /Anthropic 502: upstream exploded/i,
      },
      {
        fetchImpl: mockRawFetch('<html>proxy failure</html>', 503, 'Service Unavailable'),
        expected: /Anthropic 503: Service Unavailable/i,
      },
      {
        fetchImpl: mockRawFetch('', 504),
        expected: /Anthropic 504: request failed/i,
      },
    ];

    for (const { fetchImpl, expected } of failures) {
      await expect(
        anthropicProvider.plan(request, {
          apiKey: 'bad',
          model: 'claude-opus-4-8',
          fetchImpl,
        }),
      ).rejects.toThrow(expected);
    }
  });
});

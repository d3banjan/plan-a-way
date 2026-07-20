import { describe, expect, it } from 'vitest';
import {
  finiteNonNegative,
  isoFromUnixSeconds,
  redactSecret,
  requireDiscoveryKey,
  responseRecord,
} from './discovery';

describe('provider discovery helpers', () => {
  it('trims nonblank keys and rejects blank input before transport', () => {
    expect(requireDiscoveryKey('  key  ')).toBe('key');
    expect(() => requireDiscoveryKey(' \n\t ')).toThrow(/key.*required/i);
  });

  it('redacts raw and URL-encoded secret forms', () => {
    const key = 'key+/=?';
    const lowercaseEncoded = encodeURIComponent(key).replace(
      /%[0-9A-F]{2}/g,
      (escape) => escape.toLowerCase(),
    );
    const text = `raw ${key}; encoded ${encodeURIComponent(key)}; lowercase ${lowercaseEncoded}`;
    const redacted = redactSecret(text, key);

    expect(redacted).toBe(
      'raw [redacted]; encoded [redacted]; lowercase [redacted]',
    );
    expect(redacted).not.toContain(key);
    expect(redacted).not.toContain(encodeURIComponent(key));
  });

  it('parses successful object responses exactly once', async () => {
    const response = new Response('{"data":[]}', { status: 200 });
    await expect(responseRecord(response, 'OpenAI', 'secret'))
      .resolves.toEqual({ data: [] });
    expect(response.bodyUsed).toBe(true);
  });

  it('does not turn body-stream aborts into malformed-catalog errors', async () => {
    const abort = new DOMException('cancelled', 'AbortError');
    const body = new ReadableStream({
      start(controller) {
        controller.error(abort);
      },
    });

    await expect(responseRecord(
      new Response(body, { status: 200 }),
      'Provider',
      'secret',
    )).rejects.toBe(abort);
  });

  it.each([
    new Response('{"error":{"message":"bad secret"}}', { status: 401 }),
    new Response('<html>secret</html>', { status: 403, statusText: 'Forbidden' }),
    new Response('{broken secret', { status: 429 }),
  ])('throws provider-labelled redacted non-2xx errors', async (response) => {
    let thrown: unknown;
    try {
      await responseRecord(response, 'Provider', 'secret');
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toMatch(/Provider (401|403|429)/);
    expect(String(thrown)).not.toContain('secret');
  });

  it.each([
    '[]',
    'null',
    '"text"',
    '{broken',
  ])('rejects malformed successful catalogs: %s', async (body) => {
    await expect(responseRecord(
      new Response(body, { status: 200 }),
      'Provider',
      'secret',
    )).rejects.toThrow(/malformed model catalog response/i);
  });

  it('normalizes only finite nonnegative numbers and Unix seconds', () => {
    expect(finiteNonNegative(0)).toBe(0);
    expect(finiteNonNegative(42.5)).toBe(42.5);
    expect(finiteNonNegative(-1)).toBeUndefined();
    expect(finiteNonNegative(Number.NaN)).toBeUndefined();
    expect(finiteNonNegative('1')).toBeUndefined();

    expect(isoFromUnixSeconds(0)).toBe('1970-01-01T00:00:00.000Z');
    expect(isoFromUnixSeconds(1_721_260_800)).toBe('2024-07-18T00:00:00.000Z');
    expect(isoFromUnixSeconds(-1)).toBeUndefined();
    expect(isoFromUnixSeconds(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(isoFromUnixSeconds('1721260800')).toBeUndefined();
  });
});

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nestedErrorMessage(value: unknown): string | undefined {
  if (!isRecord(value) || !isRecord(value.error)) return undefined;
  return typeof value.error.message === 'string' && value.error.message.trim()
    ? value.error.message
    : undefined;
}

export function requireDiscoveryKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) throw new Error('API key is required');
  return trimmed;
}

export function redactSecret(value: string, secret: string): string {
  if (!secret) return value;
  const encoded = encodeURIComponent(secret);
  const withoutRaw = value.split(secret).join('[redacted]');
  if (!encoded) return withoutRaw;

  let encodedPattern = '';
  for (let index = 0; index < encoded.length; index += 1) {
    const character = encoded[index];
    const hexPair = encoded.slice(index + 1, index + 3);
    if (character === '%' && /^[0-9A-Fa-f]{2}$/.test(hexPair)) {
      encodedPattern += `%${[...hexPair].map((digit) => (
        /[A-Fa-f]/.test(digit)
          ? `[${digit.toUpperCase()}${digit.toLowerCase()}]`
          : digit
      )).join('')}`;
      index += 2;
      continue;
    }
    encodedPattern += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  return withoutRaw.replace(new RegExp(encodedPattern, 'g'), '[redacted]');
}

export function redactSecretValue<T>(value: T, secret: string): T {
  if (typeof value === 'string') {
    return redactSecret(value, secret) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecretValue(item, secret)) as T;
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        redactSecretValue(item, secret),
      ]),
    ) as T;
  }
  return value;
}

export function providerDiscoveryFailure(
  error: unknown,
  providerLabel: string,
  secret: string,
): Error {
  if (error instanceof Error && error.name === 'AbortError') return error;

  const original = error instanceof Error ? error.message : String(error);
  const detail = redactSecret(original, secret);
  const message = detail.startsWith(`${providerLabel} `)
    || detail.startsWith(`${providerLabel}:`)
    ? detail
    : `${providerLabel}: ${detail}`;

  // Do not retain the original Error: its message, stack, custom properties,
  // or nested cause may contain the credential even when our wrapper is safe.
  return new Error(message, { cause: new Error(detail) });
}

export async function responseRecord(
  response: Response,
  providerLabel: string,
  secret: string,
): Promise<UnknownRecord> {
  const text = await response.text();
  let parsed: unknown;
  let parsedObject: UnknownRecord | undefined;

  try {
    parsed = JSON.parse(text);
    if (isRecord(parsed)) parsedObject = parsed;
  } catch {
    // Status handling below preserves useful non-JSON error bodies.
  }

  if (!response.ok) {
    const detail = nestedErrorMessage(parsedObject)
      ?? (response.statusText || text.trim() || 'request failed');
    throw new Error(
      `${providerLabel} ${response.status}: ${redactSecret(detail, secret)}`,
    );
  }

  if (!parsedObject) {
    throw new Error(`${providerLabel}: malformed model catalog response`);
  }
  return parsedObject;
}

export function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

export function isoFromUnixSeconds(value: unknown): string | undefined {
  const seconds = finiteNonNegative(value);
  if (seconds === undefined) return undefined;
  try {
    return new Date(seconds * 1000).toISOString();
  } catch {
    return undefined;
  }
}

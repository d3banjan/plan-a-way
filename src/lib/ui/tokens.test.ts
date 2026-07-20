// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import license from './fonts/OFL-1.1.txt?raw';
import fontDataUrl from './fonts/noto-color-emoji-subset.woff2?inline';
import manifest from './fonts/noto-color-emoji-subset.json';
const tokensSource = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

function decodeDataUrl(dataUrl: string): Uint8Array<ArrayBuffer> {
  const payload = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Uint8Array.from(atob(payload), (character) => character.charCodeAt(0));
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('design tokens and local emoji font', () => {
  it('keeps text on the system stack and emoji on a local fallback stack', () => {
    expect(tokensSource).toContain('@font-face');
    expect(tokensSource).toMatch(/font-family:\s*["']Planner Emoji Subset["']/);
    expect(tokensSource).toContain("url('./fonts/noto-color-emoji-subset.woff2')");
    expect(tokensSource).toMatch(/--font-sans:\s*Inter,\s*ui-sans-serif/);
    expect(tokensSource).toMatch(
      /--font-emoji:\s*"Planner Emoji Subset",\s*"Noto Color Emoji",\s*"Apple Color Emoji",\s*"Segoe UI Emoji",\s*sans-serif/,
    );
    expect(tokensSource).not.toContain('--legend-height');
  });

  it('ships a small attributed subset with a verifiable manifest', async () => {
    const font = decodeDataUrl(fontDataUrl);

    expect(font.byteLength).toBeGreaterThan(0);
    expect(font.byteLength).toBeLessThan(2_000_000);
    expect(manifest.upstream).toBe('https://github.com/googlefonts/noto-emoji');
    expect(manifest.license).toBe('SIL Open Font License 1.1');
    expect(manifest.output.bytes).toBe(font.byteLength);
    expect(manifest.output.sha256).toBe(await sha256(font));
    expect(manifest.glyphs).toEqual(expect.arrayContaining(['📝', '🗒️', '🤝', '🧺']));
    expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });
});

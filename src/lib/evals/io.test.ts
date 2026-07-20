// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvalCase } from './types';
import {
  downloadJson,
  exportCasesJson,
  importCasesJson,
} from './io';

function completeCase(id = 'capture-1'): EvalCase {
  return {
    id,
    transcript: 'Add a planning note',
    messages: [
      { role: 'user', content: 'Add a planning note' },
      { role: 'assistant', content: '{"ops":[]}' },
    ],
    seed: {
      events: [
        {
          id: 'review',
          kind: 'event',
          title: 'Weekly review',
          start: '2026-07-18T09:00:00',
          end: '2026-07-18T09:30:00',
        },
      ],
    },
    expected: [
      {
        op: 'add_note',
        text: 'bring the plan',
        anchor: { relation: 'before', ref: 'weekly review' },
      },
    ],
    note: 'saved from dislike',
    createdAt: '2026-07-18T10:00:00.000Z',
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('eval JSON interchange', () => {
  it('round-trips version 1 without losing case context', () => {
    const cases = [completeCase()];
    const json = exportCasesJson(cases);

    expect(JSON.parse(json)).toEqual({ version: 1, cases });
    expect(importCasesJson(json)).toEqual(cases);
  });

  it('rejects malformed JSON and unknown versions', () => {
    expect(() => importCasesJson('{broken')).toThrow(/valid JSON/i);
    expect(() => importCasesJson(JSON.stringify({ version: 2, cases: [] }))).toThrow(
      /unsupported.*version/i,
    );
  });

  it('rejects partial case records with indexed diagnostics', () => {
    const json = JSON.stringify({
      version: 1,
      cases: [{ id: 'partial', transcript: 'missing state' }],
    });

    expect(() => importCasesJson(json)).toThrow(/case #0.*seed/is);
  });

  it('rejects a mixed import atomically', () => {
    const json = JSON.stringify({
      version: 1,
      cases: [
        completeCase('valid'),
        {
          ...completeCase('invalid'),
          expected: [{ op: 'delete_event', target: 'not in this seed' }],
        },
      ],
    });

    expect(() => importCasesJson(json)).toThrow(/case #1.*resolve #0/is);
  });

  it('rejects duplicate case IDs across an import batch', () => {
    const json = JSON.stringify({
      version: 1,
      cases: [
        completeCase('duplicate'),
        { ...completeCase('duplicate'), transcript: 'Different correction' },
      ],
    });

    expect(() => importCasesJson(json)).toThrow(
      /case #1.*duplicate id.*duplicate/is,
    );
  });

  it.each([
    ['blank id', { id: '   ' }, /case #0.*field id.*non-empty/is],
    [
      'invalid createdAt',
      { createdAt: '2026-02-30' },
      /case #0.*field createdAt.*ISO timestamp/is,
    ],
  ])('rejects imported cases with %s', (_label, patch, pattern) => {
    const json = JSON.stringify({
      version: 1,
      cases: [{ ...completeCase(), ...patch }],
    });

    expect(() => importCasesJson(json)).toThrow(pattern);
  });

  it('validates before exporting', () => {
    const invalid = {
      ...completeCase(),
      expected: [{ op: 'unknown' }],
    } as unknown as EvalCase;

    expect(() => exportCasesJson([invalid])).toThrow(/case #0.*shape #0/is);
  });
});

describe('downloadJson', () => {
  it('uses a JSON blob and revokes the URL when clicking throws', () => {
    let blob: Blob | undefined;
    const createObjectURL = vi.fn((value: Blob) => {
      blob = value;
      return 'blob:eval-export';
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('click failed');
    });

    expect(() => downloadJson([completeCase()], 'cases.json')).toThrow('click failed');
    expect(blob?.type).toBe('application/json;charset=utf-8');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:eval-export');
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('leaves no URL or anchor when URL creation throws', () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => {
        throw new Error('URL failed');
      }),
      revokeObjectURL,
    });

    expect(() => downloadJson([completeCase()])).toThrow('URL failed');
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
  });
});

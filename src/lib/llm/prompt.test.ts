import { describe, it, expect } from 'vitest';
import { buildSystemPrompt } from './prompt';
import { OP_JSON_SCHEMA } from './schema';
import type { SandboxState } from '../sandbox/types';

const state: SandboxState = {
  events: [
    {
      id: 'lunch',
      kind: 'event',
      title: 'Lunch',
      start: '2026-07-18T12:30:00',
      end: '2026-07-18T13:30:00',
    },
  ],
};

interface SchemaNode {
  type?: string | readonly string[];
  enum?: readonly string[];
  additionalProperties?: boolean;
  required?: readonly string[];
  properties?: Readonly<Record<string, SchemaNode>>;
  items?: SchemaNode;
  anyOf?: readonly SchemaNode[];
}

const schema = OP_JSON_SCHEMA as unknown as SchemaNode;

function branches(): readonly SchemaNode[] {
  return schema.properties?.ops?.items?.anyOf ?? [];
}

function branchFor(verb: string): SchemaNode {
  return branches().find((branch) => branch.properties?.op?.enum?.[0] === verb) ?? {};
}

function containsKeyword(value: unknown, keyword: string): boolean {
  if (Array.isArray(value)) return value.some((entry) => containsKeyword(entry, keyword));
  if (typeof value !== 'object' || value === null) return false;

  return Object.entries(value).some(
    ([key, entry]) => key === keyword || containsKeyword(entry, keyword),
  );
}

describe('OP_JSON_SCHEMA', () => {
  it('is an object schema with an ops array', () => {
    expect(OP_JSON_SCHEMA.type).toBe('object');
    expect((OP_JSON_SCHEMA.properties as { ops: { type: string } }).ops.type).toBe('array');
  });

  it('has one discriminated branch for each RawOp verb', () => {
    expect(branches().map((branch) => branch.properties?.op?.enum)).toEqual([
      ['add_event'],
      ['move_event'],
      ['delete_event'],
      ['block_time'],
      ['add_note'],
    ]);
  });

  it.each(['const', 'oneOf'])(
    'does not use unsupported %s composition keywords',
    (keyword) => {
      expect(containsKeyword(OP_JSON_SCHEMA, keyword)).toBe(false);
    },
  );

  it('requires each verb payload and its nullable model-facing optionals', () => {
    const requiredByVerb = {
      add_event: ['op', 'title', 'start', 'end', 'location', 'emoji', 'reason'],
      move_event: ['op', 'target', 'start', 'end', 'anchor', 'reason'],
      delete_event: ['op', 'target', 'reason'],
      block_time: ['op', 'label', 'start', 'end', 'emoji', 'reason'],
      add_note: ['op', 'text', 'anchor', 'emoji', 'reason'],
    } as const;

    for (const [verb, required] of Object.entries(requiredByVerb)) {
      const branch = branchFor(verb);
      expect(branch.required).toEqual(required);
      expect(branch.additionalProperties).toBe(false);
    }

    expect(branchFor('add_event').properties?.location?.type).toEqual(['string', 'null']);
    expect(branchFor('delete_event').properties?.reason?.type).toEqual(['string', 'null']);
    expect(branchFor('block_time').properties?.emoji?.type).toEqual(['string', 'null']);
  });

  it('models full, start-only, and anchored move_event alternatives', () => {
    const alternatives = branchFor('move_event').anyOf ?? [];
    const absolute = alternatives.find(
      (alternative) =>
        alternative.properties?.anchor?.type === 'null'
        && alternative.properties?.end?.type === 'string',
    );
    const startOnly = alternatives.find(
      (alternative) =>
        alternative.properties?.anchor?.type === 'null'
        && alternative.properties?.end?.type === 'null',
    );
    const anchored = alternatives.find(
      (alternative) => alternative.properties?.anchor?.type === 'object',
    );

    expect(alternatives).toHaveLength(3);
    expect(absolute?.properties?.start?.type).toBe('string');
    expect(absolute?.properties?.end?.type).toBe('string');
    expect(startOnly?.properties?.start?.type).toBe('string');
    expect(startOnly?.properties?.end?.type).toBe('null');
    expect(startOnly?.properties?.anchor?.type).toBe('null');
    expect(anchored?.properties?.start?.type).toBe('null');
    expect(anchored?.properties?.end?.type).toBe('null');
    expect(anchored?.properties?.anchor?.required).toEqual([
      'relation',
      'ref',
      'bufferMin',
    ]);
    expect(anchored?.properties?.anchor?.properties?.relation?.enum).toEqual([
      'before',
      'after',
    ]);
    expect(anchored?.properties?.anchor?.properties?.bufferMin?.type).toEqual([
      'number',
      'null',
    ]);
  });

  it('models ref and time add_note anchor alternatives', () => {
    const anchor = branchFor('add_note').properties?.anchor;
    const alternatives = anchor?.anyOf ?? [];
    const byReference = alternatives.find(
      (alternative) => alternative.properties?.ref?.type === 'string',
    );
    const byTime = alternatives.find(
      (alternative) => alternative.properties?.time?.type === 'string',
    );

    expect(anchor?.required).toEqual(['relation', 'ref', 'time']);
    expect(alternatives).toHaveLength(2);
    expect(byReference?.properties?.time?.type).toBe('null');
    expect(byTime?.properties?.ref?.type).toBe('null');
  });
});

describe('buildSystemPrompt', () => {
  it('names the five ops and serializes current events', () => {
    const prompt = buildSystemPrompt(state);
    for (const verb of ['add_event', 'move_event', 'delete_event', 'block_time', 'add_note']) {
      expect(prompt).toContain(verb);
    }
    expect(prompt).toContain('Lunch');
    expect(prompt).toContain('2026-07-18');
  });

  it('injects few-shot corrections when provided', () => {
    const prompt = buildSystemPrompt(state, {
      fewShot: [
        {
          transcript: 'block 2-3pm',
          expected: [
            {
              op: 'block_time',
              label: 'deep work',
              start: '2026-07-18T14:00:00',
              end: '2026-07-18T15:00:00',
            },
          ],
        },
      ],
    });
    expect(prompt).toContain('block 2-3pm');
    expect(prompt.toLowerCase()).toContain('example');
  });
});

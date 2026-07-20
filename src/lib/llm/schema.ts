// Single shared JSON Schema for the model's output: { ops: RawOp[] }.
// Each provider translates this into its own structured-output format.

const localDateTime = (nullable = false) => ({
  type: nullable ? (['string', 'null'] as const) : 'string',
  description: 'local ISO datetime, e.g. 2026-07-18T14:00:00',
});

const nullableString = (description?: string) => ({
  type: ['string', 'null'] as const,
  ...(description ? { description } : {}),
});

const nullableNumber = { type: ['number', 'null'] as const };
const nullValue = { type: 'null' } as const;

const moveAnchor = {
  type: 'object',
  additionalProperties: false,
  required: ['relation', 'ref', 'bufferMin'],
  properties: {
    relation: { type: 'string', enum: ['before', 'after'] },
    ref: { type: 'string' },
    bufferMin: nullableNumber,
  },
} as const;

const noteAnchor = {
  type: 'object',
  additionalProperties: false,
  required: ['relation', 'ref', 'time'],
  properties: {
    relation: { type: 'string', enum: ['before', 'after', 'at'] },
    ref: nullableString('natural-language reference to an existing event'),
    time: localDateTime(true),
  },
  anyOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['relation', 'ref', 'time'],
      properties: {
        relation: { type: 'string', enum: ['before', 'after', 'at'] },
        ref: { type: 'string' },
        time: nullValue,
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['relation', 'ref', 'time'],
      properties: {
        relation: { type: 'string', enum: ['before', 'after', 'at'] },
        ref: nullValue,
        time: localDateTime(),
      },
    },
  ],
} as const;

export const OP_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ops'],
  properties: {
    ops: {
      type: 'array',
      items: {
        anyOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'title', 'start', 'end', 'location', 'emoji', 'reason'],
            properties: {
              op: { type: 'string', enum: ['add_event'] },
              title: { type: 'string' },
              start: localDateTime(),
              end: localDateTime(),
              location: nullableString(),
              emoji: nullableString('single fitting emoji'),
              reason: nullableString('one short line explaining the change'),
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'target', 'start', 'end', 'anchor', 'reason'],
            properties: {
              op: { type: 'string', enum: ['move_event'] },
              target: {
                type: 'string',
                description: 'natural-language reference to an existing event',
              },
              start: localDateTime(true),
              end: localDateTime(true),
              anchor: { anyOf: [moveAnchor, nullValue] },
              reason: nullableString('one short line explaining the change'),
            },
            anyOf: [
              {
                type: 'object',
                additionalProperties: false,
                required: ['op', 'target', 'start', 'end', 'anchor', 'reason'],
                properties: {
                  op: { type: 'string', enum: ['move_event'] },
                  target: {
                    type: 'string',
                    description: 'natural-language reference to an existing event',
                  },
                  start: localDateTime(),
                  end: localDateTime(),
                  anchor: nullValue,
                  reason: nullableString('one short line explaining the change'),
                },
              },
              {
                type: 'object',
                additionalProperties: false,
                required: ['op', 'target', 'start', 'end', 'anchor', 'reason'],
                properties: {
                  op: { type: 'string', enum: ['move_event'] },
                  target: {
                    type: 'string',
                    description: 'natural-language reference to an existing event',
                  },
                  start: localDateTime(),
                  end: nullValue,
                  anchor: nullValue,
                  reason: nullableString('one short line explaining the change'),
                },
              },
              {
                type: 'object',
                additionalProperties: false,
                required: ['op', 'target', 'start', 'end', 'anchor', 'reason'],
                properties: {
                  op: { type: 'string', enum: ['move_event'] },
                  target: {
                    type: 'string',
                    description: 'natural-language reference to an existing event',
                  },
                  start: nullValue,
                  end: nullValue,
                  anchor: moveAnchor,
                  reason: nullableString('one short line explaining the change'),
                },
              },
            ],
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'target', 'reason'],
            properties: {
              op: { type: 'string', enum: ['delete_event'] },
              target: {
                type: 'string',
                description: 'natural-language reference to an existing event',
              },
              reason: nullableString('one short line explaining the change'),
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'label', 'start', 'end', 'emoji', 'reason'],
            properties: {
              op: { type: 'string', enum: ['block_time'] },
              label: { type: 'string' },
              start: localDateTime(),
              end: localDateTime(),
              emoji: nullableString('single fitting emoji'),
              reason: nullableString('one short line explaining the change'),
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['op', 'text', 'anchor', 'emoji', 'reason'],
            properties: {
              op: { type: 'string', enum: ['add_note'] },
              text: { type: 'string' },
              anchor: noteAnchor,
              emoji: nullableString('single fitting emoji'),
              reason: nullableString('one short line explaining the change'),
            },
          },
        ],
      },
    },
  },
} as const;

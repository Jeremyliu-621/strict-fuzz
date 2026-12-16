// Generators for tool parameter schemas shaped like real tool inputs:
// nested objects, optional fields, unions of object shapes, arrays, refs,
// OpenAPI `nullable`, and enums that include null.
import fc from 'fast-check';

const KEYS = ['a', 'b', 'c'];

const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export const DEFS = {
  Text: { type: 'string' },
  NullableText: { type: ['string', 'null'] },
  Obj: {
    type: 'object',
    properties: { a: { type: 'string' }, b: { type: 'integer' } },
    required: ['a'],
  },
};

const leaf = fc.constantFrom(
  { type: 'string' },
  { type: 'integer' },
  { type: 'boolean' },
  { type: 'null' },
  { type: ['string', 'null'] },
  { type: 'string', nullable: true },
  { enum: ['x', 'y'] },
  { enum: ['x', null] },
  { const: 'x' },
  { type: 'string', default: 'x' },
  { $ref: '#/$defs/Text' },
  { $ref: '#/$defs/NullableText' },
  { $ref: '#/$defs/Obj' }
);

/** @param {{ oneOf?: boolean }} options */
export const parameterSchema = (options = {}) => {
  const node = fc.letrec(tie => ({
    s: fc.oneof({ depthSize: 'small', maxDepth: 3 }, leaf, tie('obj'), tie('arr'), tie('union')),
    obj: fc
      .record({
        typed: fc.boolean(),
        properties: fc.dictionary(fc.constantFrom(...KEYS), tie('s'), { minKeys: 1, maxKeys: 3 }),
        requiredMask: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
        closed: fc.boolean(),
        nullable: fc.boolean(),
      })
      .map(({ typed, properties, requiredMask, closed, nullable }) => {
        const required = Object.keys(properties).filter((_, i) => requiredMask[i]);
        return clean({
          type: typed ? 'object' : undefined,
          properties,
          required: required.length ? required : undefined,
          additionalProperties: closed ? false : undefined,
          nullable: nullable ? true : undefined,
        });
      }),
    arr: tie('s').map(items => ({ type: 'array', items })),
    union: fc
      .tuple(
        fc.constantFrom(options.oneOf ? 'oneOf' : 'anyOf', 'anyOf'),
        fc.array(tie('s'), { minLength: 2, maxLength: 3 })
      )
      .map(([keyword, branches]) => ({ [keyword]: branches })),
  })).s;

  return fc
    .tuple(
      fc.dictionary(fc.constantFrom(...KEYS), node, { minKeys: 1, maxKeys: 3 }),
      fc.array(fc.boolean(), { minLength: 3, maxLength: 3 })
    )
    .map(([properties, mask]) => {
      const required = Object.keys(properties).filter((_, i) => mask[i]);
      return clean({
        type: 'object',
        properties,
        required: required.length ? required : undefined,
        $defs: DEFS,
      });
    });
};

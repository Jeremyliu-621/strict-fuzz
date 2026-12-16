import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toStrictJsonSchema } from '@composio/core';
import fc from 'fast-check';

import { sampleStrict, strictValidator, toolValidator } from '../src/oracle.mjs';
import { parameterSchema } from '../src/schemas.mjs';

test('sampled outputs satisfy the strict schema they were drawn from', () => {
  for (const schema of fc.sample(parameterSchema(), { seed: 3, numRuns: 100 })) {
    const { schema: strict, unsupported } = toStrictJsonSchema(schema);
    if (unsupported.length) continue;
    const valid = strictValidator(strict);
    for (let seed = 1; seed <= 5; seed++) assert.ok(valid(sampleStrict(strict, seed)));
  }
});

test('the tool oracle reads OpenAPI nullable', () => {
  const accepts = toolValidator({ type: 'object', properties: { a: { type: 'string', nullable: true } } });
  assert.equal(accepts({ a: null }), true);
  assert.equal(accepts({ a: 1 }), false);
});

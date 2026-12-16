#!/usr/bin/env node
// strict-fuzz: checks the strict-mode tool-calling round trip.
//
//   tool schema --toStrictJsonSchema--> strict schema --model--> output
//   output --omitNullToolArguments--> arguments --> tool
//
// Invariant: for every output the strict schema accepts, the arguments that
// reach the tool satisfy the tool's own schema.
//
// Usage: node src/cli.mjs [--runs 2000] [--seed 1] [--oneOf] [--sdk <path to a build>]
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

import fc from 'fast-check';

import { sampleStrict, strictValidator, toolValidator } from './oracle.mjs';
import { parameterSchema } from './schemas.mjs';

const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '2000' },
    seed: { type: 'string', default: '1' },
    oneOf: { type: 'boolean', default: false },
    sdk: { type: 'string' },
    json: { type: 'boolean', default: false },
  },
});

const sdk = values.sdk ? await import(pathToFileURL(values.sdk).href) : await import('@composio/core');
const { toStrictJsonSchema, omitNullToolArguments } = sdk;

/** Returns a counterexample for one tool schema, or undefined. */
const check = (schema, samplerSeed) => {
  const { schema: strict, source, unsupported } = toStrictJsonSchema(schema);
  if (unsupported.length) return undefined;
  const modelMayEmit = strictValidator(strict);
  const toolAccepts = toolValidator(source);
  for (let i = 0; i < 12; i++) {
    const output = sampleStrict(strict, samplerSeed + i * 7919);
    if (!modelMayEmit(output)) continue;
    const args = omitNullToolArguments(output, source);
    if (!toolAccepts(args)) return { output, args };
  }
  return undefined;
};

const runs = Number(values.runs);
const seed = Number(values.seed);
const arbitrary = fc.tuple(parameterSchema({ oneOf: values.oneOf }), fc.integer({ min: 1, max: 2 ** 30 }));

// 1. Survey: how often does the round trip break?
let broken = 0;
for (const [schema, samplerSeed] of fc.sample(arbitrary, { seed, numRuns: runs })) {
  if (check(schema, samplerSeed)) broken++;
}

// 2. Shrink: fast-check reduces a failure to a small schema you can read.
const result = fc.check(
  fc.property(arbitrary, ([schema, samplerSeed]) => check(schema, samplerSeed) === undefined),
  { seed, numRuns: runs }
);

const report = { sdk: values.sdk ?? '@composio/core (npm)', runs, seed, broken, rate: broken / runs };
if (result.failed) {
  const [[schema, samplerSeed]] = result.counterexample;
  const { $defs, ...shown } = schema;
  report.smallest = { schema: shown, ...check(schema, samplerSeed) };
}

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`${report.sdk}: ${broken} of ${runs} generated tool schemas let invalid arguments reach the tool (${(report.rate * 100).toFixed(1)}%)`);
  if (report.smallest) {
    console.log('\nSmallest failing case after shrinking:');
    console.log('  tool schema  ', JSON.stringify(report.smallest.schema));
    console.log('  model output ', JSON.stringify(report.smallest.output));
    console.log('  tool gets    ', JSON.stringify(report.smallest.args));
  }
}
process.exitCode = broken ? 1 : 0;

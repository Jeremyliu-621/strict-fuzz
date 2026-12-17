#!/usr/bin/env node
// Audit real tool schemas: which ones does the strict round trip break?
//
//   node src/audit.mjs --file tools.json                 # [{ slug, inputParameters }]
//   COMPOSIO_API_KEY=... node src/audit.mjs --toolkits github,gmail,slack
//
// `format` keywords are ignored: the sampler doesn't generate formatted strings.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

import { checkRoundTrip, hasObjectUnion } from './check.mjs';

const { values } = parseArgs({
  options: {
    file: { type: 'string' },
    toolkits: { type: 'string' },
    limit: { type: 'string', default: '1000' },
    seeds: { type: 'string', default: '50' },
    sdk: { type: 'string' },
  },
});

const sdk = values.sdk ? await import(pathToFileURL(values.sdk).href) : await import('@composio/core');

const loadTools = async () => {
  if (values.file) return JSON.parse(readFileSync(values.file, 'utf8'));
  if (!values.toolkits) throw new Error('pass --file or --toolkits (with COMPOSIO_API_KEY set)');
  const composio = new sdk.Composio({ apiKey: process.env.COMPOSIO_API_KEY });
  const tools = [];
  for (const toolkit of values.toolkits.split(',')) {
    tools.push(...(await composio.tools.getRawComposioTools({ toolkits: [toolkit], limit: Number(values.limit) })));
  }
  return tools;
};

// The sampler draws plain strings, so a `format` (date, uri, uuid) failure is
// the sampler's, not the cleanup's. Drop `format` before checking.
const withoutFormats = (node) => {
  if (Array.isArray(node)) return node.map(withoutFormats);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'format' && typeof value === 'string') continue;
    out[key] = withoutFormats(value);
  }
  return out;
};

const tools = await loadTools();
const totals = { tools: tools.length, strictUnsupported: 0, objectUnions: 0, broken: [] };
for (const tool of tools) {
  const schema = withoutFormats(tool.inputParameters ?? tool.input_parameters ?? { type: 'object', properties: {} });
  if (hasObjectUnion(schema)) totals.objectUnions++;
  for (let seed = 1; seed <= Number(values.seeds); seed++) {
    const result = checkRoundTrip(sdk, schema, seed * 104729);
    if (result?.unsupported) {
      totals.strictUnsupported++;
      break;
    }
    if (result) {
      totals.broken.push({ slug: tool.slug, output: result.output, args: result.args });
      break;
    }
  }
}

console.log(`${totals.tools} tools: ${totals.strictUnsupported} sent without strict mode, ${totals.objectUnions} with object unions, ${totals.broken.length} where a valid model output fails after cleanup`);
for (const b of totals.broken.slice(0, 20)) console.log(`  ${b.slug}\n    model ${JSON.stringify(b.output)}\n    after ${JSON.stringify(b.args)}`);
process.exitCode = totals.broken.length ? 1 : 0;

// One round-trip check, shared by the generated-schema fuzz and the real-tool audit.
import { sampleStrict, strictValidator, toolValidator } from './oracle.mjs';

/**
 * Samples model outputs the strict schema accepts and returns the first one
 * whose cleaned-up arguments the tool's own schema rejects.
 */
export const checkRoundTrip = (sdk, schema, samplerSeed, samples = 12) => {
  const { schema: strict, source, unsupported } = sdk.toStrictJsonSchema(schema);
  if (unsupported.length) return { unsupported: true };
  const modelMayEmit = strictValidator(strict);
  const toolAccepts = toolValidator(source);
  for (let i = 0; i < samples; i++) {
    const output = sampleStrict(strict, samplerSeed + i * 7919);
    if (!modelMayEmit(output)) continue;
    const args = sdk.omitNullToolArguments(output, source);
    if (!toolAccepts(args)) return { output, args };
  }
  return undefined;
};

/** Whether a schema has a union with two or more object branches anywhere. */
export const hasObjectUnion = node => {
  if (Array.isArray(node)) return node.some(hasObjectUnion);
  if (!node || typeof node !== 'object') return false;
  for (const keyword of ['anyOf', 'oneOf']) {
    const branches = node[keyword];
    if (Array.isArray(branches) && branches.filter(b => b && typeof b === 'object' && (b.properties || b.type === 'object')).length >= 2)
      return true;
  }
  return Object.entries(node).some(([key, value]) => key !== 'enum' && key !== 'const' && key !== 'default' && key !== 'examples' && hasObjectUnion(value));
};

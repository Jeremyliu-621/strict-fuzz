// What the model may send, and what the tool will accept.
import { Validator } from '@cfworker/json-schema';
import Ajv2020 from 'ajv/dist/2020.js';

const ajv = new Ajv2020({ strict: false });

/** The strict schema is what OpenAI enforces on the model's output. */
export const strictValidator = schema => ajv.compile(schema);

/**
 * The tool's own schema. OpenAPI `nullable: true` is made explicit, as the
 * Composio SDKs do before validating.
 */
export const toolValidator = schema => {
  const validator = new Validator(explicitNullable(schema), '2020-12', false);
  return value => validator.validate(value).valid;
};

const explicitNullable = node => {
  if (Array.isArray(node)) return node.map(explicitNullable);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'nullable') continue;
    out[key] = key === 'enum' || key === 'const' || key === 'default' ? value : explicitNullable(value);
  }
  return node.nullable === true ? { anyOf: [out, { type: 'null' }] } : out;
};

/** A random instance of a strict schema, driven by a seed. */
export const sampleStrict = (root, seed) => {
  let state = (seed >>> 0) || 1;
  const rand = () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 2 ** 32;
  };
  const pick = xs => xs[Math.floor(rand() * xs.length)];
  const resolve = ref => ref.replace(/^#\//, '').split('/').reduce((n, p) => n?.[p], root);

  const sample = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 12) return null;
    if (typeof node.$ref === 'string') return sample(resolve(node.$ref), depth + 1);
    if (Array.isArray(node.anyOf)) return sample(pick(node.anyOf), depth + 1);
    if (Array.isArray(node.enum)) return pick(node.enum);
    if ('const' in node) return node.const;
    const types = Array.isArray(node.type) ? node.type : node.type ? [node.type] : node.properties ? ['object'] : ['string'];
    switch (pick(types)) {
      case 'string':
        return pick(['', 'x', 'y']);
      case 'integer':
      case 'number':
        return pick([0, 1, 2]);
      case 'boolean':
        return rand() < 0.5;
      case 'array':
        return Array.from({ length: Math.floor(rand() * 3) }, () => sample(node.items, depth + 1));
      case 'object':
        return Object.fromEntries(
          Object.entries(node.properties ?? {}).map(([key, child]) => [key, sample(child, depth + 1)])
        );
      default:
        return null;
    }
  };
  return sample(root, 0);
};

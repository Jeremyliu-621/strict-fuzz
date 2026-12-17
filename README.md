# strict-fuzz

Property-based fuzzing for strict-mode tool calling.

OpenAI's strict structured outputs can't express optional fields. SDKs work around this by making every optional parameter required and nullable, then dropping the model's `null` placeholders before the tool runs. The [Composio](https://github.com/ComposioHQ/composio) SDK does this with `toStrictJsonSchema` and `omitNullToolArguments`.

The round trip has one invariant:

> For every output the strict schema accepts, the cleaned-up arguments must satisfy the tool's own schema.

When they don't, the provider's source validation rejects the call, so a model that did nothing wrong gets a failed tool call.

strict-fuzz generates tool schemas shaped like real tool inputs (nested objects, optional fields, unions of object shapes, arrays, `$ref`, OpenAPI `nullable`), samples model outputs the strict schema accepts, runs the cleanup, and checks the result against the original schema. On a failure, fast-check shrinks it to a smaller case.

## Results

2,000 generated tool schemas, seed 1:

| SDK | Schemas where a valid model output fails after cleanup |
| --- | --- |
| `@composio/core` 0.35.0 (npm) | 96 (4.8%) |
| with the fix ([see below](#the-fix)) | 3 (0.1%) |

Smallest failure on 0.35.0 after shrinking:

```text
tool schema   a: anyOf [ { a: { a: string, b: null, required [b] } }, string ]
model output  {"a":{"a":{"a":null,"b":null}}}
after cleanup {"a":{"a":{"a":null,"b":null}}}   <- a.a.a must be a string or absent
```

End to end with the real Vercel provider (`examples/vercel-provider.mjs`):

```text
@composio/core 0.35.0   tool call rejected: Property "target" does not match schema.
with the fix            tool ran with {"target":{"id":"x"}}
```

The model sent `{"target":{"id":"x","note":null}}`, which the strict schema allows.

The causes, all in union branch selection, and the same in the Python SDK:

1. A branch that doesn't declare a property was treated as accepting any value for it, even when the branch is closed.
2. When nothing matched as sent, every `null` was removed before retrying, including a `null` that a required field accepts. Then no branch matched, and the placeholders stayed.
3. The Python SDK ignored OpenAPI `nullable` when it picked a branch.

The remaining 0.1% come from combining two branches' readings property by property. A full fix means choosing a single branch's reading.

## Run it

```sh
npm install
npm run fuzz                      # against @composio/core from npm
node src/cli.mjs --runs 5000 --seed 7
node src/cli.mjs --sdk ../composio/ts/packages/core/dist/index.mjs   # a local build
node src/cli.mjs --oneOf          # also generate oneOf (strict mode loosens it to anyOf)
```

The exit code is 1 when it finds a failure, so it can run in CI.

### Audit real tools

```sh
node src/audit.mjs --file tools.json                      # [{ slug, inputParameters }]
COMPOSIO_API_KEY=... node src/audit.mjs --toolkits github,gmail,slack,notion
```

For each tool it reports whether strict mode applies, whether the schema has a union of object shapes (the risky pattern), and any sampled model output that fails after cleanup. Composio's 7 meta tools (from the docs snapshot) come back clean: none of them has an object union.

## How it works

- `src/schemas.mjs`: fast-check generators for tool parameter schemas.
- `src/oracle.mjs`: the strict schema is checked with Ajv (draft 2020-12), the tool schema with `@cfworker/json-schema`, and `sampleStrict` draws model outputs from a strict schema.
- `src/check.mjs`: the round-trip check itself.
- `src/cli.mjs`: a survey (failure rate), then a shrinking run (smallest failure).
- `src/audit.mjs`: the same check on real tool schemas.

## The fix

Reported upstream as [ComposioHQ/composio#5881](https://github.com/ComposioHQ/composio/issues/5881). I have a patch for both SDKs, with regression tests that fail before and pass after. The "with the fix" numbers above come from that patch.

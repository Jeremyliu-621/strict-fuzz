// End to end: the Vercel provider rejects a tool call the model was allowed to make.
//   node examples/vercel-provider.mjs
import { VercelProvider } from '@composio/vercel';

const tool = {
  slug: 'NOTIFY',
  description: 'Notify a target',
  inputParameters: {
    type: 'object',
    properties: {
      target: {
        anyOf: [
          { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
          {
            type: 'object',
            properties: { id: { type: 'string' }, note: { type: 'string' } },
            additionalProperties: false,
          },
        ],
      },
    },
    required: ['target'],
  },
};

const provider = new VercelProvider({ strict: true });
const vercelTool = provider.wrapTool(tool, async (_slug, args) => ({ data: args, error: null, successful: true }));

// Strict mode made `note` required-and-nullable, so this is a legal model output.
const modelOutput = { target: { id: 'x', note: null } };
try {
  const result = await vercelTool.execute(modelOutput, { toolCallId: '1', messages: [] });
  console.log('tool ran with', JSON.stringify(result.data));
} catch (error) {
  const issues = error.issues ?? JSON.parse(error.message);
  console.log('tool call rejected:', issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '));
}

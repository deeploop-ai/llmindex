import { defineCommand } from 'citty';
import { consola } from 'consola';
import { runQuery, type AgentEvent } from '@mossbase/core';
import { resolveVaultRoot } from '../utils/vault.js';
import { resolveModelArgs } from '../utils/model-args.js';
import { createStepEventLogger } from '../utils/errors.js';
import { ExitCode } from '../exit-codes.js';

export const queryCommand = defineCommand({
  meta: {
    name: 'query',
    description: 'Ask a question against the knowledge base',
  },
  args: {
    question: {
      type: 'positional',
      description: 'Question to ask',
      required: true,
    },
    save: {
      type: 'boolean',
      description: 'Save the answer as a Note in notes/',
      default: false,
    },
    model: {
      type: 'string',
      description: 'Model override (provider/model)',
    },
    baseUrl: {
      type: 'string',
      description: 'OpenAI-compatible base URL (with --model openai/...)',
    },
    vault: {
      type: 'string',
      alias: 'C',
      description: 'Vault root path',
    },
  },
  async run({ args }) {
    const vaultRoot = resolveVaultRoot(args);

    let streamed = '';
    const stepLogger = createStepEventLogger();
    const onEvent: (event: AgentEvent) => void = (event) => {
      stepLogger(event);
      if (
        event.type === 'message_update' &&
        event.assistantMessageEvent.type === 'text_delta'
      ) {
        streamed += event.assistantMessageEvent.delta;
        process.stdout.write(event.assistantMessageEvent.delta);
      }
    };

    const result = await runQuery({
      vaultRoot,
      question: args.question,
      save: args.save,
      model: resolveModelArgs(args),
      onEvent,
    });

    if (!streamed && result.text) {
      consola.log(result.text);
    } else if (streamed && !streamed.endsWith('\n')) {
      process.stdout.write('\n');
    }

    if (result.status === 'incomplete') {
      consola.warn('Agent stopped before completing (max steps reached).');
      process.exit(ExitCode.AGENT_INCOMPLETE);
    }
  },
});

import { defineCommand } from 'citty';
import { consola } from 'consola';
import { runIngest, type SourceKind } from '@mossbase/core';
import { resolveVaultRoot } from '../utils/vault.js';
import { negativeFlag } from '../utils/flags.js';
import { resolveModelArgs } from '../utils/model-args.js';
import { logAgentStep } from '../utils/errors.js';
import { ExitCode } from '../exit-codes.js';

export const ingestCommand = defineCommand({
  meta: {
    name: 'ingest',
    description: 'Ingest a source into the knowledge base',
  },
  args: {
    source: {
      type: 'positional',
      description: 'Source URI or path',
      required: true,
    },
    type: {
      type: 'string',
      description: 'Source type',
      default: 'auto',
    },
    noDraft: {
      type: 'boolean',
      description: 'Write directly without creating a draft branch',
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
    skill: {
      type: 'string',
      description: 'Extraction skill name (skills.sh / .agents/skills)',
    },
    noExtract: {
      type: 'boolean',
      description: 'Skip extraction; ingest source as-is',
      default: false,
    },
    noCache: {
      type: 'boolean',
      description: 'Bypass extract cache',
      default: false,
    },
    skipValidate: {
      type: 'boolean',
      description: 'Skip pre-ingest content validation',
      default: false,
    },
    skipTuning: {
      type: 'boolean',
      description: 'Skip pre-ingest tuning pass',
      default: false,
    },
    emphasis: {
      type: 'string',
      description: 'Steer ingest priorities; overrides tuning skip recommendations',
    },
    vault: {
      type: 'string',
      alias: 'C',
      description: 'Vault root path',
    },
  },
  async run({ args }) {
    const vaultRoot = resolveVaultRoot(args);
    const kind = args.type as SourceKind | 'auto';

    consola.info(`Ingesting ${args.source} into ${vaultRoot}`);

    const result = await runIngest({
      vaultRoot,
      source: args.source,
      kind,
      skill: args.skill,
      extract: negativeFlag(args, 'noExtract', 'extract') ? false : 'auto',
      noCache: negativeFlag(args, 'noCache', 'cache'),
      skipValidate: args.skipValidate,
      skipTuning: args.skipTuning,
      emphasis: args.emphasis,
      noDraft: negativeFlag(args, 'noDraft', 'draft'),
      model: resolveModelArgs(args),
      onStepFinish: (step) => {
        for (const call of step.toolCalls) {
          logAgentStep(call.toolName, call.input);
        }
      },
      onWarning: (message) => {
        consola.warn(message);
      },
    });

    if (result.draftBranch) {
      consola.info(`Draft branch: ${result.draftBranch}`);
    }

    if (result.text) {
      consola.log(result.text);
    }

    if (result.diff?.trim()) {
      consola.box('Diff summary');
      consola.log(result.diff);
      consola.info('Review changes, then run `mossbase approve` or `mossbase reject`.');
    }

    if (result.status === 'rejected') {
      consola.error('Ingest aborted: source content failed pre-ingest validation.');
      if (result.validation?.summary) {
        consola.warn(result.validation.summary);
      }
      for (const issue of result.validation?.issues ?? []) {
        consola.warn(`  • ${issue}`);
      }
      if (result.text) {
        consola.log(result.text);
      }
      process.exit(ExitCode.INGEST_REJECTED);
    }

    if (result.status === 'incomplete') {
      consola.warn('Agent stopped before completing (max steps reached).');
      process.exit(ExitCode.AGENT_INCOMPLETE);
    }

    if (result.status === 'complete' && (result.affects?.length ?? 0) === 0) {
      consola.warn(
        'Ingest finished without creating or updating any pages. Retry with --emphasis or --skip-tuning if the source was skipped for topical mismatch.',
      );
    }
  },
});

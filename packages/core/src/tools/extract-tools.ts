import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type } from 'typebox';
import { MossbaseError } from '../errors.js';
import { writeFileAtomic } from '../adapters/atomic-fs.js';
import {
  extractAgentOutputRejectReason,
  isAllowedExtractAgentOutput,
} from '../extraction/output-policy.js';
import { activateSkill, findSkillByName } from '../skills/activate.js';
import { isPathInsideRoot } from '../utils/path-safety.js';
import { runSafeCommand } from '../utils/safe-shell.js';
import { toAgentToolResult } from './define-tool.js';
import type { ExtractToolContext } from './extract-context.js';

const activateSkillSchema = Type.Object({
  name: Type.String({ description: 'Skill name from the catalog' }),
});

const bashSchema = Type.Object({
  command: Type.String({
    description: 'Shell command to run (non-interactive)',
  }),
  cwd: Type.Optional(
    Type.String({
      description: 'Working directory; defaults to active skill base dir',
    }),
  ),
});

const readFileSchema = Type.Object({
  path: Type.String({ description: 'Absolute or skill-relative file path' }),
});

const writeFileSchema = Type.Object({
  path: Type.String({
    description:
      'Final markdown output path (.md only, under sources/extracted/)',
  }),
  content: Type.String({ description: 'Markdown file content' }),
});

const copyFileSchema = Type.Object({
  source: Type.String({
    description: 'Source file path (absolute or skill-relative)',
  }),
  destination: Type.String({
    description:
      'Destination markdown path (.md only, under sources/extracted/)',
  }),
});

const MAX_BASH_OUTPUT = 32 * 1024;

function truncate(text: string, maxBytes: number): string {
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.length <= maxBytes) {
    return text;
  }
  return `${buffer.subarray(0, maxBytes).toString('utf8')}\n[...truncated...]`;
}

function resolveReadablePath(ctx: ExtractToolContext, inputPath: string): string {
  const absolute = isAbsolute(inputPath)
    ? resolve(inputPath)
    : ctx.activeSkillBaseDir
      ? resolve(ctx.activeSkillBaseDir, inputPath)
      : resolve(ctx.vaultRoot, inputPath);

  const vaultRoot = resolve(ctx.vaultRoot);
  const outputDir = resolve(ctx.vaultRoot, ctx.outputDir);
  const skillBase = ctx.activeSkillBaseDir
    ? resolve(ctx.activeSkillBaseDir)
    : undefined;

  const allowed =
    isPathInsideRoot(vaultRoot, absolute) ||
    isPathInsideRoot(outputDir, absolute) ||
    (skillBase ? isPathInsideRoot(skillBase, absolute) : false);

  if (!allowed) {
    throw new MossbaseError('EXTRACT_ERROR', `Read not allowed: ${inputPath}`);
  }
  if (!existsSync(absolute)) {
    throw new MossbaseError('EXTRACT_ERROR', `File not found: ${inputPath}`);
  }
  return absolute;
}

function resolveWritablePath(ctx: ExtractToolContext, inputPath: string): string {
  const outputDir = resolve(ctx.vaultRoot, ctx.outputDir);
  const vaultRoot = resolve(ctx.vaultRoot);

  const absolute = isAbsolute(inputPath)
    ? resolve(inputPath)
    : (() => {
        // Prompts pass vault-relative paths (e.g. sources/extracted/foo.md).
        const vaultRelative = resolve(vaultRoot, inputPath);
        if (vaultRelative.startsWith(outputDir)) {
          return vaultRelative;
        }
        return resolve(outputDir, inputPath);
      })();

  if (!isPathInsideRoot(outputDir, absolute)) {
    throw new MossbaseError(
      'EXTRACT_ERROR',
      `Write not allowed outside ${ctx.outputDir}: ${inputPath}`,
    );
  }

  const relativePath = relative(vaultRoot, absolute).replace(/\\/g, '/');
  if (!isAllowedExtractAgentOutput(relativePath)) {
    throw new MossbaseError(
      'EXTRACT_ERROR',
      extractAgentOutputRejectReason(relativePath),
    );
  }

  return absolute;
}

function runShellCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return runSafeCommand(command, cwd, timeoutMs).then((result) => ({
    stdout: truncate(result.stdout, MAX_BASH_OUTPUT),
    stderr: truncate(result.stderr, MAX_BASH_OUTPUT),
    exitCode: result.exitCode,
  }));
}

export function createActivateSkillTool(ctx: ExtractToolContext): AgentTool<typeof activateSkillSchema> {
  return {
    name: 'activate_skill',
    label: 'Activate skill',
    description: 'Load full instructions for an extraction skill.',
    parameters: activateSkillSchema,
    execute: async (_toolCallId, { name }) => {
      const record = findSkillByName(ctx.skills, name);
      const activated = activateSkill(record);
      ctx.activeSkillBaseDir = activated.record.baseDir;

      return toAgentToolResult({
        name: activated.record.name,
        description: activated.record.description,
        compatibility: activated.record.compatibility,
        baseDir: activated.record.baseDir,
        resources: activated.resources,
        instructions: activated.body,
      });
    },
  };
}

export function createBashTool(ctx: ExtractToolContext): AgentTool<typeof bashSchema> {
  return {
    name: 'bash',
    label: 'Run shell command',
    description:
      'Run a non-interactive shell command. Do not write scripts or temp files under sources/extracted/ — use OS temp paths for intermediates.',
    parameters: bashSchema,
    execute: async (_toolCallId, { command, cwd }) => {
      const workingDir = cwd
        ? resolveReadablePath(ctx, cwd)
        : ctx.activeSkillBaseDir ?? ctx.vaultRoot;

      const result = await runShellCommand(
        command,
        workingDir,
        ctx.config.extraction.bash_timeout_ms,
      );

      if (result.exitCode !== 0) {
        throw new MossbaseError(
          'EXTRACT_ERROR',
          `Command failed (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
        );
      }

      return toAgentToolResult(result);
    },
  };
}

export function createExtractReadFileTool(ctx: ExtractToolContext): AgentTool<typeof readFileSchema> {
  return {
    name: 'read_file',
    label: 'Read file',
    description: 'Read a file from the vault or active skill directory.',
    parameters: readFileSchema,
    execute: async (_toolCallId, { path }) => {
      const absolute = resolveReadablePath(ctx, path);
      const content = readFileSync(absolute, 'utf8');
      return toAgentToolResult({
        path: absolute,
        content: truncate(content, MAX_BASH_OUTPUT),
      });
    },
  };
}

export function createExtractWriteFileTool(ctx: ExtractToolContext): AgentTool<typeof writeFileSchema> {
  return {
    name: 'write_file',
    label: 'Write file',
    description:
      'Write the final extracted markdown (.md only) to sources/extracted/.',
    parameters: writeFileSchema,
    execute: async (_toolCallId, { path, content }) => {
      const absolute = resolveWritablePath(ctx, path);
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileAtomic(absolute, content);
      const relativePath = relative(resolve(ctx.vaultRoot), absolute).replace(
        /\\/g,
        '/',
      );
      ctx.writtenMarkdownPaths ??= [];
      ctx.writtenMarkdownPaths.push(relativePath);
      return toAgentToolResult({
        path: absolute,
        bytes: Buffer.byteLength(content, 'utf8'),
        relativePath,
      });
    },
  };
}

export function createExtractCopyFileTool(ctx: ExtractToolContext): AgentTool<typeof copyFileSchema> {
  return {
    name: 'copy_file',
    label: 'Copy file',
    description:
      'Copy a markdown file from the skill directory into sources/extracted/. Prefer this after CLI tools (e.g. firecrawl) write output under the skill baseDir.',
    parameters: copyFileSchema,
    execute: async (_toolCallId, { source, destination }) => {
      const sourcePath = resolveReadablePath(ctx, source);
      const destPath = resolveWritablePath(ctx, destination);
      mkdirSync(dirname(destPath), { recursive: true });
      copyFileSync(sourcePath, destPath);
      const relativePath = relative(resolve(ctx.vaultRoot), destPath).replace(
        /\\/g,
        '/',
      );
      ctx.writtenMarkdownPaths ??= [];
      ctx.writtenMarkdownPaths.push(relativePath);
      return toAgentToolResult({
        source: sourcePath,
        destination: destPath,
        relativePath,
        bytes: statSync(destPath).size,
      });
    },
  };
}

export function createExtractToolRegistry(ctx: ExtractToolContext) {
  return {
    activate_skill: createActivateSkillTool(ctx),
    bash: createBashTool(ctx),
    read_file: createExtractReadFileTool(ctx),
    write_file: createExtractWriteFileTool(ctx),
    copy_file: createExtractCopyFileTool(ctx),
  };
}

export type ExtractToolRegistry = ReturnType<typeof createExtractToolRegistry>;

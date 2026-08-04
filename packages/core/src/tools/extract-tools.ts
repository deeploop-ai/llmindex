import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { z } from 'zod';
import { tool, type Tool } from 'ai';
import { MossbaseError } from '../errors.js';
import { writeFileAtomic } from '../adapters/atomic-fs.js';
import {
  extractAgentOutputRejectReason,
  isAllowedExtractAgentOutput,
} from '../extraction/output-policy.js';
import { activateSkill, findSkillByName } from '../skills/activate.js';
import { isPathInsideRoot } from '../utils/path-safety.js';
import { runSafeCommand } from '../utils/safe-shell.js';
import type { ExtractToolContext } from './extract-context.js';

const activateSkillSchema = z.object({
  name: z.string().describe('Skill name from the catalog'),
});

const bashSchema = z.object({
  command: z.string().describe('Shell command to run (non-interactive)'),
  cwd: z
    .string()
    .optional()
    .describe('Working directory; defaults to active skill base dir'),
});

const readFileSchema = z.object({
  path: z.string().describe('Absolute or skill-relative file path'),
});

const writeFileSchema = z.object({
  path: z
    .string()
    .describe(
      'Final markdown output path (.md only, under sources/extracted/)',
    ),
  content: z.string().describe('Markdown file content'),
});

const copyFileSchema = z.object({
  source: z
    .string()
    .describe('Source file path (absolute or skill-relative)'),
  destination: z
    .string()
    .describe(
      'Destination markdown path (.md only, under sources/extracted/)',
    ),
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

export function createActivateSkillTool(ctx: ExtractToolContext): Tool {
  return tool({
    description: 'Load full instructions for an extraction skill.',
    inputSchema: activateSkillSchema,
    execute: async ({ name }) => {
      const record = findSkillByName(ctx.skills, name);
      const activated = activateSkill(record);
      ctx.activeSkillBaseDir = activated.record.baseDir;

      return {
        name: activated.record.name,
        description: activated.record.description,
        compatibility: activated.record.compatibility,
        baseDir: activated.record.baseDir,
        resources: activated.resources,
        instructions: activated.body,
      };
    },
  });
}

export function createBashTool(ctx: ExtractToolContext): Tool {
  return tool({
    description:
      'Run a non-interactive shell command. Do not write scripts or temp files under sources/extracted/ — use OS temp paths for intermediates.',
    inputSchema: bashSchema,
    execute: async ({ command, cwd }) => {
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

      return result;
    },
  });
}

export function createExtractReadFileTool(ctx: ExtractToolContext): Tool {
  return tool({
    description: 'Read a file from the vault or active skill directory.',
    inputSchema: readFileSchema,
    execute: async ({ path }) => {
      const absolute = resolveReadablePath(ctx, path);
      const content = readFileSync(absolute, 'utf8');
      return {
        path: absolute,
        content: truncate(content, MAX_BASH_OUTPUT),
      };
    },
  });
}

export function createExtractWriteFileTool(ctx: ExtractToolContext): Tool {
  return tool({
    description:
      'Write the final extracted markdown (.md only) to sources/extracted/.',
    inputSchema: writeFileSchema,
    execute: async ({ path, content }) => {
      const absolute = resolveWritablePath(ctx, path);
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileAtomic(absolute, content);
      const relativePath = relative(resolve(ctx.vaultRoot), absolute).replace(
        /\\/g,
        '/',
      );
      ctx.writtenMarkdownPaths ??= [];
      ctx.writtenMarkdownPaths.push(relativePath);
      return {
        path: absolute,
        bytes: Buffer.byteLength(content, 'utf8'),
        relativePath,
      };
    },
  });
}

export function createExtractCopyFileTool(ctx: ExtractToolContext): Tool {
  return tool({
    description:
      'Copy a markdown file from the skill directory into sources/extracted/. Prefer this after CLI tools (e.g. firecrawl) write output under the skill baseDir.',
    inputSchema: copyFileSchema,
    execute: async ({ source, destination }) => {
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
      return {
        source: sourcePath,
        destination: destPath,
        relativePath,
        bytes: statSync(destPath).size,
      };
    },
  });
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

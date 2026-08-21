export * from './okf/types.js';
export { parseOKF, serializeOKF } from './okf/document.js';
export { validateForRead, validateForWrite } from './okf/validator.js';
export {
  conceptIdToPath,
  isReservedFilename,
  parseConceptId,
  pathToConceptId,
  resolveLink,
  RESERVED_FILENAMES,
} from './okf/paths.js';
export { regenerateIndexes } from './okf/index-builder.js';
export { FsKnowledgeStore } from './adapters/fs-store.js';
export {
  appendFileAtomic,
  writeFileAtomic,
} from './adapters/atomic-fs.js';
export {
  isVaultLocked,
  tryAcquireVaultLock,
  withVaultLock,
} from './adapters/vault-lock.js';
export type { VaultLockMode } from './adapters/vault-lock.js';
export {
  getCurrentMutation,
  recoverPendingJournals,
  runInMutation,
} from './engine/mutation.js';
export type {
  Mutation,
  MutationJournalRecord,
  RecoveryReport,
} from './engine/mutation.js';
export {
  createDraftBranchName,
  SimpleGitAdapter,
} from './adapters/simple-git.js';
export { fetchUrl, type FetchResult } from './adapters/fetch.js';
export { createSourceAdapter } from './adapters/source-registry.js';
export type {
  CreateSourceAdapterInput,
  GitAdapter,
  GitCommit,
  KnowledgeStore,
  SourceAdapter,
  SourceContent,
  SourceItem,
  SourceKind,
} from './adapters/types.js';
export { createToolRegistry, TOOL_NAMES, type ToolName, type ToolRegistry } from './tools/registry.js';
export { getToolInputSchema } from './tools/extract-schema.js';
export {
  appendLogSchema,
  emptySchema,
  fetchUrlSchema,
  getPageStructureSchema,
  gitCommitSchema,
  gitCreateBranchSchema,
  gitDiffSchema,
  gitLogSchema,
  gitMergeSchema,
  listPagesSchema,
  pathSchema,
  readIndexSchema,
  readPageSchema,
  readSourceSchema,
  searchKbSchema,
  writeIndexSchema,
  writePageSchema,
} from './tools/schemas.js';
export {
  runIngestSchema,
  runIngestStatusSchema,
  runExtractSchema,
  runLintSchema,
  runQuerySchema,
} from './tools/mcp-schemas.js';
export {
  loadVaultConfig,
  loadUserConfig,
  parseVaultConfig,
  parseUserConfig,
  createDefaultVaultConfig,
  ensureUserConfigExists,
  type VaultConfig,
  type UserConfig,
  type ModelSpec,
  type ExtractionConfig,
  type CompileConfig,
  type AssetsConfig,
} from './config/vault-config.js';
export { deepMergeRecord } from './config/merge.js';
export {
  discoverVaultPath,
  findVaultInAncestors,
  isVaultRoot,
} from './config/vault-discovery.js';
export {
  loadVaultRegistry,
  saveVaultRegistry,
  registerVault,
  unregisterVault,
  setDefaultVault,
  listRegisteredVaults,
  getRegisteredDefaultVault,
  vaultRegistrySchema,
  type VaultRegistry,
  type VaultRecord,
  type RegisterVaultOptions,
} from './config/vault-registry.js';
export {
  getDefaultVaultPath,
  getUserConfigDir,
  getUserConfigPath,
  getVaultRegistryPath,
  getUserAgentsSkillsDir,
  getUserMossbaseSkillsDir,
} from './config/user-paths.js';
export {
  runIngest,
  runExtract,
  resolveIngestSource,
  runQuery,
  runLint,
  runLintDeterministic,
  runValidate,
  runTuningPass,
  runMossbaseAgent,
  resolvePiModel,
  parseModelOverride,
  createRetryStreamFn,
  buildSystemPrompt,
  pickTools,
  defaultSessionDir,
  type AgentEvent,
  type AgentMessage,
  type AgentResult,
  type AgentStatus,
  type AgentTool,
  type IngestRunOptions,
  type IngestRunResult,
  type ExtractRunOptions,
  type ExtractRunResult,
  type QueryRunOptions,
  type LintRunOptions,
  type LintRunResult,
  type ValidateRunOptions,
  type ValidateRunResult,
  type TuningRunOptions,
  type TuningRunResult,
} from './engine/index.js';
export { runDeterministicLint, type LintIssue } from './lint/checks.js';
export { computeHealthScore, summarizeLintIssues } from './lint/score.js';
export { buildLintReport, writeLintReport, type LintReport } from './lint/report.js';
export { runVaultLintChecks } from './lint/vault-lint.js';
export {
  resolveSchemaPacksRoot,
  type SchemaPackName,
} from './schema-pack/resolve-root.js';
export {
  listSchemaPacks,
  runSwitchSchemaPack,
  type SwitchSchemaPackOptions,
  type SwitchSchemaPackReport,
} from './schema-pack/switch-pack.js';
export { runMigrate, type MigrateOptions, type MigrateReport } from './migrate/runner.js';
export {
  discoverRebuildSources,
  type RebuildSource,
  type RebuildSourceOrigin,
} from './rebuild/discover-sources.js';
export { resetWikiContent } from './rebuild/reset-wiki.js';
export {
  runRebuild,
  type RebuildOptions,
  type RebuildReport,
  type RebuildSourceResult,
  type RebuildSourceStatus,
} from './rebuild/runner.js';
export { ShellSession, type ShellTaskProposal, type ShellTaskResult, type ShellSessionState, type ShellTaskType } from './shell/session.js';
export { classifyIntentFastPath, isWriteTask, parseCrawlParams } from './shell/intent-fast-path.js';
export {
  extractVaultLinks,
  openObsidianPage,
  openVaultPage,
  resolveVaultPagePath,
} from './shell/open-refs.js';
export {
  loadShellSession,
  saveShellSession,
  clearShellSession,
  vaultSessionHash,
} from './shell/session-store.js';
export { runShellAgentTurn } from './shell/shell-runner.js';
export { executeShellTask } from './shell/dispatch.js';
export { parsePoliciesConfig, type PoliciesConfig } from './policies/config.js';
export {
  analyzeLineStructure,
  checkSourceContent,
  type ContentHeuristicResult,
  type LineStructureMetrics,
} from './validation/content-heuristics.js';
export { discoverSkills } from './skills/discovery.js';
export { buildSkillCatalog } from './skills/catalog.js';
export { resolveExtractRoute } from './skills/router.js';
export { parseSkillMd } from './skills/parse-skill-md.js';
export { loadSourceManifest, registerExtractProvenance, registerIngestProvenance } from './provenance/manifest.js';
export { isProjectSkillsTrusted, writeProjectSkillTrust, readProjectSkillTrust } from './skills/trust.js';
export { matchGlob, resolveSkillOverride } from './skills/glob-match.js';
export type {
  SkillRecord,
  ExtractKind,
  ExtractRoute,
  ExtractMeta,
} from './skills/types.js';
export { createRunnerSetup } from './engine/index.js';
export { buildGraph, walkConcepts } from './viewer/graph.js';
export type { Concept, GraphBundle } from './viewer/types.js';

export {
  MossbaseError,
  OKFDocumentError,
  OKFValidationError,
  type ErrorCode,
} from './errors.js';

export {
  approveDraftBranch,
  isDraftBranch,
  rejectDraftBranch,
  resolveMainBranch,
} from './git/draft-workflow.js';
export { CORE_VERSION } from './version.js';

export type {
  CompileOptions,
  CompilePhase,
  CompileReport,
  CompileState,
  CompileStatus,
  OutlineAnchor,
  OutlineNode,
  SourceAsset,
  SourceRecord,
  Span,
  SpanStatus,
} from './compile/types.js';

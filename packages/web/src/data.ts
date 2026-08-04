import {
  FsKnowledgeStore,
  buildGraph,
  loadVaultConfig,
  runLintDeterministic,
  walkConcepts,
  type GraphBundle,
  type LintReport,
  type OKFDocument,
} from '@mossbase/core';

export interface VaultData {
  readonly vaultRoot: string;
  vaultName(): string;
  listPages(): Promise<string[]>;
  readPage(relativePath: string): Promise<OKFDocument>;
  lintReport(): Promise<LintReport>;
  graph(): GraphBundle;
}

export function createVaultData(vaultRoot: string): VaultData {
  const store = new FsKnowledgeStore(vaultRoot);
  return {
    vaultRoot: store.vaultRoot,
    vaultName: () => loadVaultConfig(store.vaultRoot).name,
    listPages: () => store.listPages(),
    readPage: (relativePath) => store.readPage(relativePath),
    lintReport: () => runLintDeterministic(store.vaultRoot),
    graph: () => buildGraph(walkConcepts(store.vaultRoot)),
  };
}

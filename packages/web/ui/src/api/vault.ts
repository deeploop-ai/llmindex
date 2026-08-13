import { apiFetch } from './client';

export interface VaultMeta {
  version: string;
  coreVersion: string;
  name: string;
  description: string;
  vaultRoot: string;
}

export interface PageDoc {
  path: string;
  frontmatter: Record<string, unknown>;
  body: string;
}

export interface PageLinkInfo {
  path: string;
  links: string[];
  backlinks: string[];
}

export interface GitStatusInfo {
  available: boolean;
  branch?: string;
  onDraft: boolean;
  uncommitted: boolean;
  recentCommits?: Array<{ hash: string; message: string; date: string }>;
}

export interface DocumentInfo {
  id: string;
  uri: string;
  source: 'manifest' | 'raw';
  path?: string;
  fetchedAt?: string;
  ingestedAt?: string;
  affects?: string[];
}

export type VaultConfig = Record<string, any>;

export interface GraphNodeData {
  id: string;
  label: string;
  type: string;
  description: string;
  resource: string;
  tags: string[];
  color: string;
  size: number;
}

export interface GraphNode {
  data: GraphNodeData;
}

export interface GraphEdge {
  data: {
    id: string;
    source: string;
    target: string;
  };
}

export interface GraphBundle {
  nodes: GraphNode[];
  edges: GraphEdge[];
  bodies: Record<string, string>;
  types: string[];
  palette: Record<string, string>;
}

export function getMeta(): Promise<VaultMeta> {
  return apiFetch<VaultMeta>('/api/meta');
}

export function getConfig(): Promise<VaultConfig> {
  return apiFetch<VaultConfig>('/api/config');
}

export function patchConfig(patch: Record<string, unknown>): Promise<VaultConfig> {
  return apiFetch<VaultConfig>('/api/config', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function listPages(): Promise<string[]> {
  return apiFetch<string[]>('/api/pages');
}

export function getPage(path: string): Promise<PageDoc> {
  return apiFetch<PageDoc>(`/api/pages/${encodePath(path)}`);
}

export function getPageLinks(path: string): Promise<PageLinkInfo> {
  return apiFetch<PageLinkInfo>(`/api/page/links/${encodePath(path)}`);
}

export function putPage(path: string, content: string): Promise<PageDoc> {
  return apiFetch<PageDoc>(`/api/page/${encodePath(path)}`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  });
}

export function deletePage(path: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/page/${encodePath(path)}`, {
    method: 'DELETE',
  });
}

export function getGraph(): Promise<GraphBundle> {
  return apiFetch<GraphBundle>('/api/graph');
}

export function getLintReport(): Promise<any> {
  return apiFetch<any>('/api/lint');
}

export function getLog(limit = 30): Promise<string[]> {
  return apiFetch<string[]>(`/api/log?limit=${limit}`);
}

export function getDocs(): Promise<DocumentInfo[]> {
  return apiFetch<DocumentInfo[]>('/api/docs');
}

export function getStatus(): Promise<GitStatusInfo> {
  return apiFetch<GitStatusInfo>('/api/status');
}

export function approveDraft(): Promise<{ ok: boolean; branch: string }> {
  return apiFetch<{ ok: boolean; branch: string }>('/api/draft/approve', {
    method: 'POST',
  });
}

export function rejectDraft(branch?: string): Promise<{ ok: boolean; branch: string }> {
  return apiFetch<{ ok: boolean; branch: string }>('/api/draft/reject', {
    method: 'POST',
    body: JSON.stringify({ branch }),
  });
}

function encodePath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

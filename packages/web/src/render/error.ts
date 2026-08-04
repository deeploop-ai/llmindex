import { escapeHtml } from './escape.js';
import { layout } from './layout.js';

export function renderError(status: number, message: string): string {
  return layout(`${status}`, `<h1>${status}</h1><p>${escapeHtml(message)}</p>`);
}

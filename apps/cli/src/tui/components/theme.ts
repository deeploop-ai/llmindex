import type { MarkdownTheme } from '@earendil-works/pi-tui';

export const theme = {
  bold: (text: string): string => `\x1b[1m${text}\x1b[22m`,
  dim: (text: string): string => `\x1b[2m${text}\x1b[22m`,
  italic: (text: string): string => `\x1b[3m${text}\x1b[23m`,
  underline: (text: string): string => `\x1b[4m${text}\x1b[24m`,
  strikethrough: (text: string): string => `\x1b[9m${text}\x1b[29m`,
  magenta: (text: string): string => `\x1b[35m${text}\x1b[39m`,
  green: (text: string): string => `\x1b[32m${text}\x1b[39m`,
  cyan: (text: string): string => `\x1b[36m${text}\x1b[39m`,
  yellow: (text: string): string => `\x1b[33m${text}\x1b[39m`,
  red: (text: string): string => `\x1b[31m${text}\x1b[39m`,
  white: (text: string): string => `\x1b[37m${text}\x1b[39m`,
  gray: (text: string): string => `\x1b[90m${text}\x1b[39m`,
  cyanBright: (text: string): string => `\x1b[96m${text}\x1b[39m`,
  redBright: (text: string): string => `\x1b[91m${text}\x1b[39m`,
  toolPendingBg: (text: string): string => `\x1b[48;5;236m${text}\x1b[49m`,
  toolSuccessBg: (text: string): string => `\x1b[48;5;22m${text}\x1b[49m`,
  toolErrorBg: (text: string): string => `\x1b[48;5;52m${text}\x1b[49m`,
} as const;

export const markdownTheme: MarkdownTheme = {
  heading: (text) => theme.magenta(theme.bold(text)),
  link: (text) => theme.underline(theme.cyanBright(text)),
  linkUrl: (text) => theme.gray(text),
  code: (text) => theme.cyan(text),
  codeBlock: (text) => theme.cyan(text),
  codeBlockBorder: (text) => theme.gray(text),
  quote: (text) => theme.gray(theme.italic(text)),
  quoteBorder: (text) => theme.gray(text),
  hr: (text) => theme.gray(text),
  listBullet: (text) => theme.cyan(text),
  bold: (text) => theme.bold(text),
  italic: (text) => theme.italic(text),
  strikethrough: (text) => theme.strikethrough(text),
  underline: (text) => theme.underline(text),
};

import { escapeHtml } from './escape.js';

export function layout(title: string, contentHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body>
<nav class="topnav">
<a href="/">Pages</a>
<a href="/graph">Graph</a>
<a href="/lint">Lint</a>
</nav>
<main>
${contentHtml}
</main>
</body>
</html>`;
}

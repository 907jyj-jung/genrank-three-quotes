import { escapeHtml } from './render-sheets';

export function renderSourceLink(href: string, label: string): string {
  return `<a class="source-link" href="${escapeHtml(href)}" target="_blank" rel="noopener" aria-label="${escapeHtml(label)} GenRank 원본"><span>원본</span></a>`;
}

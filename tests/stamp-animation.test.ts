import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');

function media(preference: string) {
  const marker = '@media (prefers-reduced-motion: ' + preference + ')';
  const blocks: string[] = [];
  let from = 0;
  while (true) {
    const start = css.indexOf(marker, from);
    if (start < 0) break;
    const open = css.indexOf('{', start);
    let depth = 1;
    let end = open + 1;
    while (depth > 0 && end < css.length) {
      if (css[end] === '{') depth++;
      if (css[end] === '}') depth--;
      end++;
    }
    blocks.push(css.slice(open + 1, end - 1));
    from = end;
  }
  return blocks.join('\n');
}

describe('stamp animation styles', () => {
  it('plays the stamp press only when motion is allowed', () => {
    expect(media('no-preference')).toMatch(/#raw-compare-panel:not\(\[hidden\]\) \.review-stamp\s*\{\s*animation:\s*stamp-press 300ms ease-out;/);
    expect(css).toMatch(/@keyframes stamp-press[\s\S]*?to \{ opacity: 1; transform: rotate\(-2deg\) scale\(1\); \}/);
  });

  it('disables the stamp animation for reduced motion', () => {
    expect(media('reduce')).toMatch(/#raw-compare-panel \.review-stamp\s*\{\s*animation:\s*none;\s*transform:\s*rotate\(-2deg\);\s*opacity:\s*1;/);
    const declarations = [...css.matchAll(/animation(?:-name)?\s*:\s*stamp-press/g)];
    expect(declarations).toHaveLength(1);
  });
});

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { pageMetadata } from '../src/lib/site-data';
import { renderOgImage } from '../src/pages/og/[kind]/[key].png';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const site = new URL('https://injaej.github.io/genrank-three-quotes/');
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function imageTag(head: string, attribute: 'name' | 'property', tag: string) {
  return head.match(new RegExp(`<meta ${attribute}="${tag}" content="([^"]*)"`))?.[1];
}

it('shares a unique 1200×630 PNG for every page', async () => {
  const built = existsSync(dist);
  const htmlPaths = pageMetadata.map(({ path }) => path.endsWith('.html') ? path : `${path}index.html`);
  if (built) {
    const actualHtmlPaths = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.html'));
    expect(actualHtmlPaths.map((path) => path.split(sep).join('/')).sort()).toEqual([...htmlPaths].sort());
  }

  const urls = new Set<string>();
  const images = new Map<string, string>();
  for (const [index, meta] of pageMetadata.entries()) {
    const label = `/${meta.path}`;
    const url = new URL(`og/${meta.image}.png`, site);
    expect(urls.has(url.href), `Duplicate image URL for ${label}`).toBe(false);
    urls.add(url.href);

    let png: Buffer;
    if (built) {
      const html = readFileSync(join(dist, htmlPaths[index]), 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      expect(imageTag(head, 'property', 'og:image'), label).toBe(url.href);
      expect(imageTag(head, 'name', 'twitter:image'), label).toBe(url.href);
      expect(imageTag(head, 'property', 'og:image:width'), label).toBe('1200');
      expect(imageTag(head, 'property', 'og:image:height'), label).toBe('630');
      const alt = imageTag(head, 'property', 'og:image:alt');
      expect(alt, label).toBeTruthy();
      expect(imageTag(head, 'name', 'twitter:image:alt'), label).toBe(alt);
      png = readFileSync(join(dist, url.pathname.slice(site.pathname.length)));
    } else {
      png = await renderOgImage(meta);
    }

    expect(png.subarray(0, 8), label).toEqual(pngSignature);
    expect(png.toString('ascii', 12, 16), label).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], label).toEqual([1200, 630]);
    const hash = createHash('sha256').update(png).digest('hex');
    expect(images.get(hash), `Duplicate PNG for ${label}`).toBeUndefined();
    images.set(hash, label);
  }
}, 60_000);

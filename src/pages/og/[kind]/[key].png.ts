import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { pageMetadata, snapshot, type PageMeta } from '../../../lib/site-data';

const font = readFile(join(process.cwd(), 'src/assets/fonts/DoHyeon-Regular.ttf'));
const width = 1200;
const height = 630;
const margin = 64;
const panelWidth = width - 2 * margin;
const panelHeight = height - 2 * margin;
const border = 3;
const contentX = 54;
const contentY = 36;
const contentWidth = panelWidth - 2 * (border + contentX);

export function getStaticPaths() {
  return pageMetadata.map((meta) => {
    const [kind, key] = meta.image.split('/');
    return { params: { kind, key }, props: { meta } };
  });
}

function legacyTitleSize(title: string) {
  const glyphs = Array.from(title);
  const estimatedWidth = glyphs.reduce((sum, glyph) => sum + (/\s/u.test(glyph) ? 0.4 : 0.9), 0);
  // Aim for one line. For much longer names, allow wrapping before shrinking further.
  const oneLineSize = Math.floor(contentWidth / (estimatedWidth + 1));
  const twoLineSize = Math.floor(contentWidth / (Math.ceil(glyphs.length / 2) + 2));
  return Math.min(64, Math.max(42, oneLineSize), twoLineSize);
}

export async function renderOgImage({ imageTitle, imageFact }: PageMeta) {
  const fontSize = imageFact ? 56 : legacyTitleSize(imageTitle);
  const titleWrapping = imageFact
    ? { wordBreak: 'keep-all', overflowWrap: 'break-word', textWrap: 'balance' }
    : { wordBreak: 'break-word' };
  const svg = await satori({
    type: 'div',
    props: {
      style: { display: 'flex', width, height, background: '#D7B48A', color: '#1F2A36' },
      children: {
        type: 'div',
        props: {
          style: { display: 'flex', margin, width: panelWidth - 2 * border, height: panelHeight - 2 * border,
            flexShrink: 0, border: `${border}px solid #1F2A36`, background: '#F3E3C3' },
          children: {
            type: 'div',
            props: {
              style: { display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                margin: `${contentY}px ${contentX}px`, width: contentWidth, height: panelHeight - 2 * (border + contentY) },
              children: [
                { type: 'div', props: { style: { fontSize: 32 }, children: '이사 견적 세 장' } },
                { type: 'div', props: { style: { fontSize, lineHeight: 1.16, ...titleWrapping }, children: imageTitle } },
                ...(imageFact ? [{ type: 'div', props: { style: { fontSize: 32 }, children: imageFact } }] : []),
                { type: 'div', props: { style: { display: 'flex', justifyContent: 'space-between',
                  borderTop: '2px solid #1F2A36', paddingTop: 24, fontSize: 27 }, children: [
                  { type: 'span', props: { children: '출처: GenRank.com' } },
                  { type: 'span', props: { children: `${snapshot.weekStart} 주` } },
                ] } },
              ],
            },
          },
        },
      },
    },
  }, { width, height, fonts: [{ name: 'Do Hyeon', data: await font, weight: 400 }] });
  return new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
}

export const GET: APIRoute<{ meta: PageMeta }> = async ({ props }) => {
  const png = await renderOgImage(props.meta);
  return new Response(Uint8Array.from(png), { headers: { 'Content-Type': 'image/png' } });
};

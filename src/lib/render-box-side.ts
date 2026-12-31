import { BOX_SIDE_LEGEND, BOX_SIDE_SOURCE, type BoxSide } from './box-side';
import { questionLink } from './links';
import { escapeHtml } from './render-sheets';
import { renderSourceLink } from './render-source-link';
import type { Snapshot } from './schema';

export function renderBoxSide(side: BoxSide | null, snapshot: Snapshot): string {
  if (!side) return '';
  const region = snapshot.regions.find(({ slug }) => slug === side.slug);
  const source = renderSourceLink(questionLink(region?.questionSlug ?? null), side.title);
  const names = (values: string[]) => values.map((name) => `<span>${escapeHtml(name)}</span>`).join(' ');
  const edgeBreak = Math.ceil(side.edgeNames.length / 2);

  return `<section class="box-side" aria-labelledby="box-side-title">
    <h2 id="box-side-title" tabindex="-1">${escapeHtml(side.title)}</h2>
    <div class="box-side-face">
      <div class="box-side-edge">${names(side.edgeNames.slice(0, edgeBreak))}</div>
      <div class="box-side-center">${names(side.centerNames)}</div>
      <div class="box-side-edge">${names(side.edgeNames.slice(edgeBreak))}</div>
    </div>
    <div class="box-side-facts">
      <p class="box-side-fact">${escapeHtml(side.fact)}</p>
      <p>${BOX_SIDE_LEGEND}</p>
      <p class="box-side-credit"><span>${BOX_SIDE_SOURCE}</span> <span>${escapeHtml(side.week)}</span> ${source}</p>
    </div>
    <button type="button" class="button box-side-button" data-box-side-save disabled>상자 옆면 저장</button>
    <p class="small" data-box-side-status role="status" hidden></p>
  </section>`;
}

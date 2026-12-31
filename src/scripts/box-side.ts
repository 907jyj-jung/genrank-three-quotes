import { computeBoxSide, type BoxSide } from '../lib/box-side';
import { renderBoxSide } from '../lib/render-box-side';
import type { Snapshot } from '../lib/schema';
import { saveBoxSideImage } from './box-side-image';
import { note, type WorkspaceDom } from './workspace-dom';

export function bindBoxSide(model: WorkspaceDom) {
  const container = model.get('#box-side');
  const view = model.get<HTMLButtonElement>('#box-side-view');
  let side: BoxSide | null = null;
  let previousSnapshot: Snapshot | undefined;
  let previousRegion: string | null;

  view.addEventListener('click', () => {
    const title = container.querySelector<HTMLElement>('#box-side-title');
    title?.focus({ preventScroll: true });
    title?.scrollIntoView();
  });

  container.addEventListener('click', async (event) => {
    const button = event.target;
    if (!(button instanceof HTMLButtonElement) || !button.hasAttribute('data-box-side-save') || !side) return;
    const status = container.querySelector<HTMLElement>('[data-box-side-status]')!;
    note(status, '');
    button.disabled = true;
    try {
      await saveBoxSideImage(side);
    } catch {
      note(status, '상자 옆면을 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      button.disabled = false;
    }
  });

  return (regionSlug: string | null) => {
    if (previousSnapshot === model.snapshot && previousRegion === regionSlug) return;
    previousSnapshot = model.snapshot;
    previousRegion = regionSlug;
    side = computeBoxSide(model.snapshot, regionSlug);
    container.innerHTML = renderBoxSide(side, model.snapshot);
    container.hidden = !side;
    view.hidden = !side;
    const save = container.querySelector<HTMLButtonElement>('[data-box-side-save]');
    if (save) save.disabled = false;
  };
}

import { afterEach, expect, it, vi } from 'vitest';
import { saveBoxSideImage } from '../src/scripts/box-side-image';

vi.mock('../src/scripts/result-image', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/scripts/result-image')>(),
  downloadBlob: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('loads fonts and draws the same base-prefixed Suncheon address on the PNG', async () => {
  vi.stubEnv('BASE_URL', '/genrank-three-quotes/');
  const load = vi.fn();
  const fillText = vi.fn();
  const context = {
    fillText,
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    measureText: () => ({ width: 100 }),
  };
  vi.stubGlobal('document', {
    fonts: { load },
    documentElement: {},
    createElement: () => ({
      getContext: () => context,
      toBlob: (callback: BlobCallback) => callback(new Blob()),
    }),
  });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

  await saveBoxSideImage({
    slug: 'suncheon', name: '순천시', title: '순천시 상자 옆면', week: '2026-12-27 주 측정',
    centerNames: ['가곡파익스프레스'], edgeNames: [], localMentions: 5, totalMentions: 5,
    fact: '순천시 질문에서만 나온 이사업체 이름 1곳 · 언급 5/5건',
  });

  const address = '/genrank-three-quotes/area/suncheon/';
  expect(load).toHaveBeenCalledWith(expect.any(String), expect.stringContaining(address));
  expect(fillText.mock.calls.map(([value]) => value)).toContain(address);
});

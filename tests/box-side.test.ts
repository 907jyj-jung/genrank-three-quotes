import { describe, expect, it } from 'vitest';
import data from '../data/snapshot.json';
import { computeBoxSide, computeLocalOnlyExpressSummary, formatLocalOnlyExpressSummary, parseHomeFact, parseHomeFactHeadline } from '../src/lib/box-side';
import { renderBoxSide } from '../src/lib/render-box-side';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';

const snapshot = snapshotSchema.parse(data);

describe('box side', () => {
  it('counts local-only mover families whose names include 익스프레스', () => {
    const summary = computeLocalOnlyExpressSummary(snapshot);
    expect(summary).toEqual({ regionCount: 32, localCount: 22, expressCount: 16, percentage: 72.7 });
    expect(formatLocalOnlyExpressSummary(summary)).toBe("32개 지역 전체로 보면, 지역에서만 나온 이사업체 22곳 중 16곳(72.7%)은 이름에 '익스프레스'가 들어간다");
  });

  it('uses Suncheon names and counts from its regional question', () => {
    expect(computeBoxSide(snapshot, 'suncheon')).toMatchObject({
      centerNames: ['가고파익스프레스', '남도익스프레스'],
      edgeNames: ['모두이사', '서경석 이사방', '숨고', '아정당이사'],
      localMentions: 20,
      totalMentions: 32,
      fact: '순천시 질문에서만 나온 이사업체 이름 2곳 · 언급 20/32건',
    });
  });

  it('orders names by 가나다 even when the mention counts have the opposite order', () => {
    const region = snapshot.regions.find(({ slug }) => slug === 'suncheon')!;
    const byMentions = Object.entries(region.mentions)
      .sort(([, a], [, b]) => b - a)
      .map(([id, count]) => [snapshot.entities[id].displayName, count])
      .filter(([name]) => name === '가고파익스프레스' || name === '남도익스프레스');
    expect(byMentions).toEqual([['남도익스프레스', 15], ['가고파익스프레스', 5]]);
    expect(computeBoxSide(snapshot, 'suncheon')?.centerNames).toEqual(['가고파익스프레스', '남도익스프레스']);
  });

  it('leaves the center empty when there are no local-only movers', () => {
    for (const slug of ['asan', 'busan', 'gg-paju', 'gg-pyeongtaek', 'incheon', 'jinju', 'ulsan', 'yangsan']) {
      expect(computeBoxSide(snapshot, slug), slug).toMatchObject({
        centerNames: [],
        localMentions: 0,
        fact: '이 지역 질문에서는 이 지역에서만 나온 이사업체 이름이 없습니다.',
      });
    }
  });

  it('uses one name per family, including aliases across national and regional questions', () => {
    const entity = Object.values(snapshot.entities)[0];
    const example: Snapshot = {
      ...snapshot,
      entities: {
        national: { ...entity, family: 'shared', displayName: '전국', kind: 'mover' },
        branch: { ...entity, family: 'shared', displayName: '공통 지점', kind: 'mover' },
        local: { ...entity, family: 'local', displayName: '가나이사', kind: 'mover' },
        alias: { ...entity, family: 'local', displayName: '가나익스프레스', kind: 'mover' },
        platform: { ...entity, family: 'platform', displayName: '동네 중개 앱', kind: 'platform' },
        unseen: { ...entity, family: 'unseen', displayName: '언급 없는 업체', kind: 'mover' },
      },
      conditions: [{ ...snapshot.conditions[0], mentions: { national: 2 } }],
      regions: [
        { ...snapshot.regions[0], mentions: { branch: 6, alias: 5, local: 3, platform: 4, unseen: 0 } },
        { ...snapshot.regions[1], mentions: { alias: 2 } },
      ],
    };
    expect(computeBoxSide(example, example.regions[0].slug)).toMatchObject({
      centerNames: ['가나이사'], edgeNames: ['공통 지점', '동네 중개 앱'], localMentions: 8, totalMentions: 18,
    });
    expect(computeLocalOnlyExpressSummary(example)).toEqual({ regionCount: 2, localCount: 1, expressCount: 1, percentage: 100 });
  });

  it('returns no box content without a measured region', () => {
    for (const slug of [null, 'other', 'unknown']) {
      const side = computeBoxSide(snapshot, slug);
      expect(side).toBeNull();
      expect(renderBoxSide(side, snapshot)).toBe('');
    }
  });

  it('reads only the top-level headline string from new-facts.json', () => {
    expect(parseHomeFactHeadline(JSON.stringify({
      headline: '  AI 지역 질문 496쌍 중 201쌍은 공통 이사업체 0곳  ',
      value: 201,
      unit: 'pairs',
      weekStart: '2026-12-27',
      facts: [],
    }))).toBe('AI 지역 질문 496쌍 중 201쌍은 공통 이사업체 0곳');
    expect(parseHomeFactHeadline(undefined)).toBeNull();
    expect(parseHomeFactHeadline('')).toBeNull();
    expect(parseHomeFactHeadline('   ')).toBeNull();
    expect(parseHomeFactHeadline('{not-json')).toBeNull();
    expect(parseHomeFactHeadline('[]')).toBeNull();
    expect(parseHomeFactHeadline('null')).toBeNull();
    expect(parseHomeFactHeadline(JSON.stringify({ headline: '' }))).toBeNull();
    expect(parseHomeFactHeadline(JSON.stringify({ headline: '   ' }))).toBeNull();
    expect(parseHomeFactHeadline(JSON.stringify({ headline: 201 }))).toBeNull();
    expect(parseHomeFactHeadline(JSON.stringify({ sentence: '이전 필드', text: '이전 필드' }))).toBeNull();
  });

  it('parses optional top-level headlineNote only when headline is present and note is a non-blank string', () => {
    const headline = 'AI 지역 질문 496쌍 중 201쌍은 공통 이사업체 0곳';
    const note = '저장된 지역별 상위 8개 후보 기준';

    expect(parseHomeFact(JSON.stringify({
      headline: `  ${headline}  `,
      headlineNote: `  ${note}  `,
    }))).toEqual({ headline, note });

    expect(parseHomeFact(JSON.stringify({ headline, headlineNote: '' }))).toEqual({ headline, note: null });
    expect(parseHomeFact(JSON.stringify({ headline, headlineNote: '   ' }))).toEqual({ headline, note: null });
    expect(parseHomeFact(JSON.stringify({ headline }))).toEqual({ headline, note: null });

    for (const headlineNote of [8, true, null, [note], { text: note }]) {
      expect(parseHomeFact(JSON.stringify({ headline, headlineNote }))).toEqual({ headline, note: null });
    }

    expect(parseHomeFact(JSON.stringify({ headlineNote: note }))).toBeNull();
    expect(parseHomeFact(JSON.stringify({ headline: '', headlineNote: note }))).toBeNull();
    expect(parseHomeFact(JSON.stringify({ headline: '   ', headlineNote: note }))).toBeNull();
    expect(parseHomeFact(JSON.stringify({ headline: 201, headlineNote: note }))).toBeNull();
    expect(parseHomeFact(undefined)).toBeNull();
    expect(parseHomeFact('{not-json')).toBeNull();
  });
});

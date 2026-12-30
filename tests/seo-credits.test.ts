import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createCalendarEvent } from '../src/lib/calendar';
import {
  areaPages, homeMeta, methodMeta, movePages, moverPages, pageMetadata, searchKeywords,
} from '../src/lib/site-data';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = (path: string) => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');
const site = 'https://907jyj-jung.github.io/genrank-three-quotes/';

describe('SEO and creator credits', () => {
  it('uses the submitted titles and descriptions on every page', () => {
    expect(homeMeta.title).toContain('이사 견적 세 장');
    expect(homeMeta.title).toBe('이사 견적 세 장, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장');
    expect(homeMeta.description).toBe('포장이사, 반포장이사, 원룸 이사 조건을 고르면 견적을 물어볼 곳 세 곳을 고릅니다. 같은 요청서를 보내고 통화하며 들은 금액을 적어 한 곳을 정하세요.');

    for (const { condition, meta } of movePages) {
      expect(meta.title).toBe(`${condition.label} 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장`);
      expect(meta.description).toBe(`${condition.label} 견적을 물어볼 곳 세 곳을 최근 4주 AI 답변 기록에서 고릅니다. 같은 요청서를 보내고 통화 내용을 적어 두세요. 출처: GenRank.com`);
    }
    for (const { region, meta } of areaPages) {
      expect(meta.title).toBe(`${region.name} 이사 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장`);
      expect(meta.description).toBe(`${region.name}에서 출발하는 이사 견적을 물어볼 곳 세 곳을 고릅니다. 셋째 장은 ${region.name} 기록을 먼저 봅니다. 출처: GenRank.com`);
    }
    for (const { entity, regions, meta } of moverPages) {
      const label = entity.displayName + ' (' + (regions.length ? regions.map(({ name }) => name).join(', ') : '전국') + ')';
      expect(meta.title).toBe(label + ' 이사 견적 문의 전에 볼 기록 | 이사 견적 세 장');
      expect(meta.description).toBe(label + '가 어떤 이사 조건과 지역 질문의 AI 답변에 나왔는지 최근 4주 기록으로 봅니다. 이 업체를 넣어 견적 요청서를 쓸 수 있습니다.');
    }
    expect(methodMeta.title).toBe('세 곳을 고르는 방법 | 이사 견적 세 장');
    expect(methodMeta.description).toBe('언급 기록에서 견적 문의처 세 곳을 고르는 규칙과 업체 분류 기준, 측정 한계를 설명합니다.');

    const layout = source('src/layouts/Layout.astro');
    for (const tag of [
      '<title>{meta.title}</title>',
      '<meta name="description" content={meta.description} />',
      '<meta property="og:title" content={meta.title} />',
      '<meta property="og:description" content={meta.description} />',
      '<meta name="twitter:title" content={meta.title} />',
      '<meta name="twitter:description" content={meta.description} />',
    ]) expect(layout).toContain(tag);

    const keywords = searchKeywords('부산');
    for (const keyword of [
      '이사 견적', '포장이사 견적', '반포장이사 견적', '원룸 이사 견적',
      '이사업체 고르기', '이삿짐센터 견적 문의', '이사 견적 요청서',
      '부산 이사 견적', '보관이사', '장거리 이사 견적',
    ]) expect(keywords).toContain(keyword);
    expect(searchKeywords('수원')).toContain('수원 이사 견적');
    for (const meta of pageMetadata) {
      expect(`${meta.title} ${meta.description}`).not.toMatch(/이사업체 순위|이사업체 비교 사이트/);
    }
  });

  it('gives every page a unique title and description and identifies movers by company and region', () => {
    const titles = pageMetadata.map(({ title }) => title);
    const descriptions = pageMetadata.map(({ description }) => description);
    expect(new Set(titles).size, 'duplicate page titles').toBe(pageMetadata.length);
    expect(new Set(descriptions).size, 'duplicate page descriptions').toBe(pageMetadata.length);

    for (const { entity, regions, meta } of moverPages) {
      const region = regions.length ? regions.map(({ name }) => name).join(', ') : '전국';
      expect(meta.title.startsWith(`${entity.displayName} (${region}`), meta.title).toBe(true);
      expect(meta.title).toMatch(/ 이사 견적 문의 전에 볼 기록 \| 이사 견적 세 장$/);
      expect(meta.description.startsWith(`${entity.displayName} (${region}`), meta.description).toBe(true);
      expect(meta.description.endsWith('가 어떤 이사 조건과 지역 질문의 AI 답변에 나왔는지 최근 4주 기록으로 봅니다. 이 업체를 넣어 견적 요청서를 쓸 수 있습니다.')).toBe(true);
    }
  });


  it('allows all crawlers and points to the sitemap under the GitHub Pages base', () => {
    const path = 'public/robots.txt';
    expect(existsSync(join(root, path))).toBe(true);
    const robots = source(path).split('\n');
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).toContain(`Sitemap: ${site}sitemap-index.xml`);
    expect(robots.some((line) => /^Disallow:\s*\S/i.test(line))).toBe(false);

    const config = source('astro.config.mjs');
    expect(config).toContain("base = '/genrank-three-quotes/'");
    expect(config).toContain("site: 'https://907jyj-jung.github.io'");
    expect(config).toContain('@astrojs/sitemap');
  });

  it('credits injaej wherever the creator is shown', () => {
    const layout = source('src/layouts/Layout.astro');
    const footer = layout.match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? '';
    const readme = source('README.md');
    const license = source('LICENSE');
    const calendar = createCalendarEvent({
      date: '2026-12-31', title: '이사', uid: 'test@example.org', stamp: new Date('2026-12-30T00:00:00Z'),
    }).replaceAll('\r\n ', '');

    expect(footer).toContain('제작자: injaej');
    expect(readme).toContain('제작자: injaej');
    expect(license.split('\n')[2]).toBe('Copyright (c) 2026 injaej');
    expect(calendar.split('\r\n')).toContain('PRODID:-//injaej//GenRank Three Quotes//KO');

    const withoutRepositoryUrls = (text: string) => text
      .replaceAll('https://907jyj-jung.github.io', '')
      .replaceAll('https://github.com/907jyj-jung/', '');
    for (const text of [layout, readme, license, calendar]) {
      expect(withoutRepositoryUrls(text)).not.toContain('907jyj-jung');
    }
  });
});

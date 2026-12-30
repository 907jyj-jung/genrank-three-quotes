import { describe, expect, it } from 'vitest';
import rawSnapshot from '../data/snapshot.json';
import conditions from '../data/conditions.json';
import { renderSheets, telephoneHref } from '../src/lib/render-sheets';
import { moverKeys } from '../src/lib/routes';
import { snapshotSchema } from '../src/lib/schema';
import { selectQuotes } from '../src/lib/select';
import { staleMessage } from '../src/lib/freshness';
import { applySelection, finalParticle, formatMoneyInput, initialState, resolveCards, restoreState } from '../src/lib/workspace';

const snapshot = snapshotSchema.parse(rawSnapshot);
const selection = { conditionSlugs: [conditions.defaultSlug], excludePlatforms: false, regionSlug: null };
const buildState = () => initialState(selection, selectQuotes(snapshot, selection).cards);

describe('workspace state', () => {
  it('round-trips editable text, call records, visited candidates and the current step', () => {
    const state = buildState();
    state.stage = 'decision';
    state.text = '직접 정리한 요청서';
    state.editedText = true;
    state.calls[0].baseAmount = '600,000';
    state.seenIds.push('previous-candidate');
    state.decided = 0;
    expect(restoreState(JSON.stringify(state))).toEqual(JSON.parse(JSON.stringify(state)));
    expect(restoreState('not valid json')).toBeNull();
    expect(restoreState('{"version":2}')).toBeNull();
  });

  it('holds recorded sheets when the selection changes and resets unheld calls', () => {
    const state = buildState();
    state.calls[0].phone = '02-123-4567';
    const next = { ...selection, regionSlug: 'busan' };
    const kept = applySelection(snapshot, state, next, true);
    expect(kept.cards[0]).toEqual(state.cards[0]);
    expect(kept.calls[0].phone).toBe('02-123-4567');
    expect(kept.cards[2]?.source).toBe('regional');
    expect(applySelection(snapshot, state, next, false).calls[0].phone).toBe('');
  });

  it('renders a disappeared entity with its saved and escaped name', () => {
    const state = buildState();
    state.cards[0] = { ...state.cards[0]!, id: 'gone-id', name: '업체 <b> & "이름"' };
    const html = renderSheets(snapshot, state, '/project/');
    expect(html).toContain('업체 &lt;b&gt; &amp; &quot;이름&quot;');
    expect(html).toContain('이번 주 기록에는 없는 업체입니다');
    expect(html).toContain('href="/project/mover/');
    expect(html).not.toContain('<b>');
  });

  it('revalidates restored cards against current snapshot platform classification', () => {
    const saved = buildState();
    saved.selection = {
      conditionSlugs: ['logistics-moving-transactional-packing-moving'],
      regionSlug: 'gg-yongin',
      excludePlatforms: false,
    };
    saved.cards = [
      {
        id: '506bfa4e-f0f7-4fd1-ab72-0cce3b40c3a2',
        name: '영구크린',
        family: 'younggu',
        kind: 'mover',
        source: 'national',
        questions: ['logistics-moving-transactional-packing-moving'],
      },
      {
        id: 'b2454b4c-dfdc-4c06-9c5b-a3b27af1b7e4',
        name: '짐싸',
        family: 'zimssa',
        kind: 'platform',
        source: 'national',
        questions: ['logistics-moving-transactional-packing-moving'],
      },
      {
        id: '0cd14039-edec-4e44-aa6e-7841c92a0626',
        name: '모두이사',
        family: '모두이사',
        kind: 'mover',
        source: 'regional',
        questions: ['services-logistics-moving--gg-yongin'],
      },
    ];
    const restored = restoreState(JSON.stringify(saved))!;
    const resolved = resolveCards(snapshot, restored);
    const platforms = resolved.filter((card) => card && (card.source === 'manual' ? card.kind : card.entity.kind) === 'platform');
    expect(platforms).toHaveLength(1);
    expect(resolved[1] && resolved[1].source !== 'manual' ? resolved[1].entity.name : '').toBe('짐싸');
    expect(resolved[2]).toBeNull();
    const html = renderSheets(snapshot, restored);
    expect(html).toContain('짐싸');
    expect(html).not.toContain('모두이사');

    const reconciled = restoreState(JSON.stringify({ ...saved, decided: 2 }), snapshot)!;
    expect(reconciled.cards[1]?.kind).toBe('platform');
    expect(reconciled.cards[2]).toBeNull();
    expect(reconciled.decided).toBeNull();
  });

  it('displays current platform label for reclassified saved cards and drops platforms when excludePlatforms is on', () => {
    const saved = buildState();
    saved.selection = {
      conditionSlugs: ['logistics-moving-transactional-packing-moving'],
      regionSlug: 'gg-yongin',
      excludePlatforms: false,
    };
    saved.cards = [
      {
        id: '506bfa4e-f0f7-4fd1-ab72-0cce3b40c3a2',
        name: '영구크린',
        family: 'younggu',
        kind: 'mover',
        source: 'national',
        questions: ['logistics-moving-transactional-packing-moving'],
      },
      {
        id: '0cd14039-edec-4e44-aa6e-7841c92a0626',
        name: '모두이사',
        family: '모두이사',
        kind: 'mover',
        source: 'regional',
        questions: ['services-logistics-moving--gg-yongin'],
      },
      null,
    ];
    const restored = restoreState(JSON.stringify(saved))!;
    const html = renderSheets(snapshot, restored);
    expect(html).toContain('모두이사');
    expect(html).toMatch(/견적을 여러 업체에 이어 주는 곳<\/p>\s*<h3 id="sheet-name-1">모두이사<\/h3>/);

    const excluded = restoreState(JSON.stringify({
      ...saved,
      selection: { ...saved.selection, excludePlatforms: true },
    }))!;
    const resolvedExcluded = resolveCards(snapshot, excluded);
    expect(resolvedExcluded[0]).not.toBeNull();
    expect(resolvedExcluded[1]).toBeNull();
  });
});

describe('display helpers', () => {
  it('formats numeric input around its current caret', () => {
    expect(formatMoneyInput('850000', 6)).toEqual({ text: '850,000', caret: 7 });
    expect(formatMoneyInput('1850,000', 1)).toEqual({ text: '1,850,000', caret: 1 });
    expect(formatMoneyInput('', 0)).toEqual({ text: '', caret: 0 });
  });

  it('uses the Korean measurement date boundary and decision particle', () => {
    expect(staleMessage('2026-12-27', new Date('2027-01-09T14:59:00Z'))).toBe('');
    expect(staleMessage('2026-12-27', new Date('2027-01-09T15:00:00Z'))).toContain('2026-12-27 주');
    expect(['가', '달', '짐'].map(finalParticle)).toEqual(['로', '로', '으로']);
    expect(telephoneHref('+82 (2) 123-4567')).toBe('tel:+8221234567');
    expect(telephoneHref('02#123')).toBeNull();
  });

  it('falls back to safe IDs for reserved or colliding slugs', () => {
    const example = Object.values(snapshot.entities)[0];
    const keys = moverKeys({
      'id-a': { ...example, slug: 'NUL' },
      'id-b': { ...example, slug: 'Hello' },
      'id-c': { ...example, slug: 'hello' },
      'id-d': { ...example, slug: 'id-a' },
      'id-e': { ...example, slug: '서울 이름' },
    });
    expect(Array.from(keys.values())).toEqual(['id-a', 'Hello', 'id-c', 'id-d', 'id-e']);
  });
});

import { describe, expect, it } from 'vitest';
import rawSnapshot from '../data/snapshot.json';
import conditions from '../data/conditions.json';
import { renderSheets, telephoneHref } from '../src/lib/render-sheets';
import { moverKeys } from '../src/lib/routes';
import { snapshotSchema } from '../src/lib/schema';
import { selectQuotes } from '../src/lib/select';
import { staleMessage } from '../src/lib/freshness';
import { applySelection, finalParticle, formatMoneyInput, initialState, restoreState } from '../src/lib/workspace';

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

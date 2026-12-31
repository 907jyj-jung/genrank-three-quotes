import { describe, expect, it } from 'vitest';
import snapshot from '../data/snapshot.json';
import { snapshotSchema } from '../src/lib/schema';
import {
  emptyResultMessage, shouldShowEmptyResult, snapshotFailureMessage, snapshotReadFailure, SLOW_RESPONSE_MS,
} from '../src/lib/stability-states';

describe('빈 결과', () => {
  it('조건을 고르지 않으면 안내하지 않는다', () => {
    expect(shouldShowEmptyResult(false, 3, false)).toBe(false);
  });

  it('조건을 골랐고 세 장이 모두 비어 있으면 안내한다', () => {
    expect(shouldShowEmptyResult(true, 3, false)).toBe(true);
    expect(shouldShowEmptyResult(true, 0, false)).toBe(false);
  });

  it('업체가 한 장이라도 있으면 안내하지 않는다', () => {
    expect(shouldShowEmptyResult(true, 2, true)).toBe(false);
    expect(shouldShowEmptyResult(true, 3, true)).toBe(false);
  });

  it('지역과 중개 앱 선택에 맞는 안내만 넣는다', () => {
    for (const hasRegion of [false, true]) {
      for (const excludesPlatforms of [false, true]) {
        const message = emptyResultMessage(hasRegion, excludesPlatforms);
        expect(message).toContain('고른 조건에 맞는 문의처가 없습니다.');
        expect(message).toContain('조건을 줄이거나 아는 업체를 ‘직접 넣기’로 넣을 수 있습니다.');
        expect(message.includes('지역 선택 안 함')).toBe(hasRegion);
        expect(message.includes('중개 앱 빼기')).toBe(excludesPlatforms);
        expect(message).not.toMatch(/순위|추천|최고/);
      }
    }
  });
});

describe('스냅샷 요청', () => {
  it('지연 안내 기준은 2초다', () => {
    expect(SLOW_RESPONSE_MS).toBe(2000);
  });

  it('요청과 본문의 네트워크 오류, 손상된 JSON, 시간 초과를 구분한다', () => {
    const { signal } = new AbortController();
    expect(snapshotReadFailure(new TypeError(), signal, 'fetch')).toEqual({ kind: 'network' });
    expect(snapshotReadFailure(new TypeError(), signal, 'json')).toEqual({ kind: 'network' });
    expect(snapshotReadFailure(new SyntaxError(), signal, 'json')).toEqual({ kind: 'invalid-json' });
    expect(snapshotReadFailure(new DOMException('', 'AbortError'), signal, 'fetch')).toEqual({ kind: 'timeout' });
  });

  it('본문을 읽는 중 요청이 중단됐으면 시간 초과로 분류한다', () => {
    const controller = new AbortController();
    controller.abort();
    expect(snapshotReadFailure(new TypeError(), controller.signal, 'json')).toEqual({ kind: 'timeout' });
  });

  it.each(['{}', JSON.stringify({ ...snapshot, schemaVersion: snapshot.schemaVersion + 1 })])(
    '앱이 파싱할 수 있는 JSON도 스키마에 맞지 않을 수 있다 (%#)',
    (text) => {
      expect(snapshotSchema.safeParse(snapshot).success).toBe(true);
      expect(snapshotSchema.safeParse(JSON.parse(text)).success).toBe(false);
    },
  );

  it('오류 원인별로 한국어 재시도 안내를 제공한다', () => {
    const cases = [
      [{ kind: 'network' }, '네트워크 연결을 확인'],
      [{ kind: 'http', status: 404 }, 'HTTP 404'],
      [{ kind: 'invalid-json' }, '손상되어 불러오지 못했습니다'],
      [{ kind: 'schema' }, '형식이 맞지 않습니다'],
      [{ kind: 'timeout' }, '시간이 초과됐습니다'],
      [{ kind: 'render' }, '연결을 확인하고 다시 불러 주세요'],
    ] as const;

    for (const [failure, phrase] of cases) {
      const message = snapshotFailureMessage(failure);
      expect(message).toContain(phrase);
      expect(message).toMatch(/^문의처 기록.*다시 불러 주세요\.$/);
    }
  });
});

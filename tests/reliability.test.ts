import { describe, expect, it } from 'vitest';
import rawSnapshot from '../data/snapshot.json';
import conditions from '../data/conditions.json';
import { formatKstDateTime } from '../src/lib/freshness';
import {
  classifyStoredState,
  failActionState,
  idleActionState,
  isAbortError,
  readStoredState,
  resumeTarget,
  startActionState,
  succeedActionState,
} from '../src/lib/reliability';
import { snapshotSchema } from '../src/lib/schema';
import { selectQuotes } from '../src/lib/select';
import { initialState, STAGES, STORAGE_KEY } from '../src/lib/workspace';

const snapshot = snapshotSchema.parse(rawSnapshot);
const selection = { conditionSlugs: [conditions.defaultSlug], excludePlatforms: false, regionSlug: null };
const buildState = () => initialState(selection, selectQuotes(snapshot, selection).cards);

describe('formatKstDateTime', () => {
  it('formats UTC and offset ISO timestamps in Asia/Seoul (KST)', () => {
    expect(formatKstDateTime('2026-12-30T21:45:21.816Z')).toBe('2026년 12월 31일 06:45');
    expect(formatKstDateTime('2026-01-05T01:17:00Z')).toBe('2026년 1월 5일 10:17');
    expect(formatKstDateTime('2026-01-05T15:00:00Z')).toBe('2026년 1월 6일 00:00');
    expect(formatKstDateTime('2026-12-31T06:45:00+09:00')).toBe('2026년 12월 31일 06:45');
    expect(formatKstDateTime('2026-12-30T16:45:00-05:00')).toBe('2026년 12월 31일 06:45');
  });

  it('returns an empty string for invalid timestamps', () => {
    expect(formatKstDateTime('')).toBe('');
    expect(formatKstDateTime('not-a-date')).toBe('');
  });
});

describe('storage read classification', () => {
  it('classifies missing, valid, corrupt, and unavailable storage cleanly', () => {
    expect(classifyStoredState(null, snapshot)).toEqual({ status: 'missing' });
    expect(classifyStoredState('{', snapshot)).toEqual({ status: 'corrupt' });
    expect(classifyStoredState('', snapshot)).toEqual({ status: 'corrupt' });
    expect(classifyStoredState('{"version":2}', snapshot)).toEqual({ status: 'corrupt' });

    const state = buildState();
    state.stage = 'request';
    const valid = classifyStoredState(JSON.stringify(state), snapshot);
    expect(valid.status).toBe('ok');
    if (valid.status === 'ok') {
      expect(valid.state.stage).toBe('request');
    }
  });

  it('reads from a Storage-like provider and catches getter/getItem failures', () => {
    const state = buildState();
    const ok = readStoredState(() => ({ getItem: () => JSON.stringify(state) }), STORAGE_KEY, snapshot);
    expect(ok.status).toBe('ok');

    const missing = readStoredState(() => ({ getItem: () => null }), STORAGE_KEY, snapshot);
    expect(missing).toEqual({ status: 'missing' });

    const corrupt = readStoredState(() => ({ getItem: () => '{' }), STORAGE_KEY, snapshot);
    expect(corrupt).toEqual({ status: 'corrupt' });

    const getterThrows = readStoredState(() => {
      throw new DOMException('disabled', 'SecurityError');
    }, STORAGE_KEY, snapshot);
    expect(getterThrows).toEqual({ status: 'unavailable' });

    const getItemThrows = readStoredState(() => ({
      getItem: () => {
        throw new Error('blocked');
      },
    }), STORAGE_KEY, snapshot);
    expect(getItemThrows).toEqual({ status: 'unavailable' });
  });
});

describe('retry-state and resume helpers', () => {
  it('transitions action feedback state across idle, loading, error, and success', () => {
    const idle = idleActionState<'image' | 'calendar-move'>();
    expect(idle).toEqual({ phase: 'idle', message: '', retryAction: null });

    const loading = startActionState<'image'>('비교 결과 이미지를 만들고 있습니다.');
    expect(loading).toEqual({ phase: 'loading', message: '비교 결과 이미지를 만들고 있습니다.', retryAction: null });

    const failed = failActionState('이미지를 만들지 못했습니다.', 'image');
    expect(failed).toEqual({ phase: 'error', message: '이미지를 만들지 못했습니다.', retryAction: 'image' });

    const done = succeedActionState<'image'>('비교 결과 이미지를 저장했습니다.');
    expect(done).toEqual({ phase: 'success', message: '비교 결과 이미지를 저장했습니다.', retryAction: null });
  });

  it('detects AbortError consistently across DOMException and plain Error objects', () => {
    expect(isAbortError(new DOMException('cancelled', 'AbortError'))).toBe(true);
    expect(isAbortError(Object.assign(new Error('cancelled'), { name: 'AbortError' }))).toBe(true);
    expect(isAbortError(new Error('network'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  it('maps every workspace stage to a hash link and Korean label', () => {
    for (const stage of STAGES) {
      const target = resumeTarget(stage);
      expect(target.href).toBe(`#${stage}`);
      expect(target.label.length).toBeGreaterThan(0);
    }
  });
});

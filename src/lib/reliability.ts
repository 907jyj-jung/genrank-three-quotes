import type { Snapshot } from './schema';
import { restoreState, type Stage, type WorkspaceState } from './workspace';

export const SLOW_RESPONSE_MS = 1500;
export const LOADING_NOTICE_MS = 800;

export function emptyResultNotice(conditionCount: number, excludePlatforms: boolean, hasRegion: boolean): string {
  if (conditionCount === 0) return '이사 종류를 하나 고르면 문의처 세 곳이 나옵니다.';

  return [
    '고른 조건에 맞는 문의처가 0곳입니다.',
    hasRegion ? '출발 지역을 ‘지역 선택 안 함’으로 바꿔 보세요.' : '',
    excludePlatforms ? '‘중개 앱 빼기’ 선택을 해제해 보세요.' : '',
    '아는 이사업체를 직접 넣을 수도 있습니다.',
  ].filter(Boolean).join(' ');
}

export function slowResponseNotice(): string {
  return '응답이 평소보다 늦어지고 있습니다. 현재 화면으로 먼저 작업하실 수 있으며, 잠시 후 다시 불러올 수 있습니다.';
}

export function snapshotErrorNotice(): string {
  return '문의처 기록을 불러오지 못했습니다. 연결을 확인하고 다시 불러 주세요.';
}

export type StorageReadResult =
  | { status: 'missing' }
  | { status: 'ok'; state: WorkspaceState }
  | { status: 'corrupt' }
  | { status: 'unavailable' };

export function classifyStoredState(serialized: string | null, snapshot?: Snapshot): StorageReadResult {
  if (serialized === null) return { status: 'missing' };
  const state = restoreState(serialized, snapshot);
  return state ? { status: 'ok', state } : { status: 'corrupt' };
}

export function readStoredState(
  getStorage: () => Pick<Storage, 'getItem'>,
  key: string,
  snapshot?: Snapshot,
): StorageReadResult {
  let serialized: string | null;
  try {
    serialized = getStorage().getItem(key);
  } catch {
    return { status: 'unavailable' };
  }
  return classifyStoredState(serialized, snapshot);
}

export type ActionPhase = 'idle' | 'loading' | 'success' | 'error';

export type ActionFeedbackState<TAction extends string = string> = {
  phase: ActionPhase;
  message: string;
  retryAction: TAction | null;
};

export function idleActionState<TAction extends string = string>(): ActionFeedbackState<TAction> {
  return { phase: 'idle', message: '', retryAction: null };
}

export function startActionState<TAction extends string = string>(
  message: string,
): ActionFeedbackState<TAction> {
  return { phase: 'loading', message, retryAction: null };
}

export function succeedActionState<TAction extends string = string>(
  message: string,
): ActionFeedbackState<TAction> {
  return { phase: 'success', message, retryAction: null };
}

export function failActionState<TAction extends string = string>(
  message: string,
  retryAction: TAction,
): ActionFeedbackState<TAction> {
  return { phase: 'error', message, retryAction };
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && (error as { name?: unknown }).name === 'AbortError';
}

const STAGE_LABELS: Record<Stage, string> = {
  conditions: '이사 조건으로 이동',
  sheets: '견적 문의처 세 장으로 이동',
  request: '견적 요청서로 이동',
  compare: '통화 비교표로 이동',
  decision: '결정 단계로 이동',
};

export function resumeTarget(stage: Stage): { href: string; label: string } {
  return { href: `#${stage}`, label: STAGE_LABELS[stage] };
}

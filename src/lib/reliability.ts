import type { Snapshot } from './schema';
import { restoreState, type Stage, type WorkspaceState } from './workspace';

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

export const SLOW_RESPONSE_MS = 2000;
export const SLOW_RESPONSE_MESSAGE = '문의처 기록을 불러오는 데 평소보다 오래 걸리고 있습니다. 지금 보이는 화면으로 계속 진행할 수 있습니다.';

export function shouldShowEmptyResult(hasConditions: boolean, emptySheets: number, hasCompany: boolean): boolean {
  return hasConditions && emptySheets === 3 && !hasCompany;
}

export function emptyResultMessage(hasRegion: boolean, excludesPlatforms: boolean): string {
  const sentences = ['고른 조건에 맞는 문의처가 없습니다.'];
  if (hasRegion) sentences.push('지역을 ‘지역 선택 안 함’으로 바꿔 보세요.');
  if (excludesPlatforms) sentences.push('‘중개 앱 빼기’ 선택을 해제해 보세요.');
  sentences.push('조건을 줄이거나 아는 업체를 ‘직접 넣기’로 넣을 수 있습니다.');
  return sentences.join(' ');
}

export type SnapshotObservation =
  | { type: 'request-error'; aborted: boolean }
  | { type: 'http-error'; status: number }
  | { type: 'body'; text: string };

export type SnapshotFailure =
  | { kind: 'network' | 'invalid-json' | 'schema' | 'timeout' }
  | { kind: 'http'; status: number };

// Call only once the app has shown its snapshot error and retry button.
export function classifySnapshotFailure(observation: SnapshotObservation, aborted = false): SnapshotFailure {
  if (aborted || (observation.type === 'request-error' && observation.aborted)) return { kind: 'timeout' };
  if (observation.type === 'request-error') return { kind: 'network' };
  if (observation.type === 'http-error') return { kind: 'http', status: observation.status };

  try {
    JSON.parse(observation.text);
  } catch {
    return { kind: 'invalid-json' };
  }
  return { kind: 'schema' };
}

export function snapshotFailureMessage(failure: SnapshotFailure): string {
  switch (failure.kind) {
    case 'network': return '문의처 기록을 불러오지 못했습니다. 네트워크 연결을 확인하고 다시 불러 주세요.';
    case 'http': return `문의처 기록을 불러오지 못했습니다 (HTTP ${failure.status}). 다시 불러 주세요.`;
    case 'invalid-json': return '문의처 기록 파일이 손상되어 불러오지 못했습니다. 다시 불러 주세요.';
    case 'schema': return '문의처 기록 파일의 형식이 맞지 않습니다. 다시 불러 주세요.';
    case 'timeout': return '문의처 기록을 불러오는 시간이 초과됐습니다. 다시 불러 주세요.';
  }
}

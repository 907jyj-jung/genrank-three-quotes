/**
 * GenRank V2 데이터 계약 (타입 전용 파일).
 *
 * 프론트개발과 개발 리드가 함께 쓰는 형태 정의다. 런타임 코드는 두지 않는다.
 * 자세한 설명·예시·null 규칙은 저장소의
 * docs/V2-DATA-CONTRACT.md 와 이 파일을 기준으로 한다.
 *
 * 파일 경로
 * - 통찰: 빌드 때 src/lib/insights.ts 의 buildInsights(snapshot) 로 계산한다.
 *   같은 내용을 fixtures/v2/insights.example.json 에 예시로 둔다.
 * - 주간 기록: data/history/YYYY-MM-DD.json (파일 이름 = 그 주의 weekStart)
 * - 주간 변화: data/weekly-diff.json
 * - 주간 변화 예시: fixtures/v2/weekly-diff.example.json
 */

/** 백분율. 0~100, 소수 1자리로 반올림한 값. */
export type Pct = number;

/** 퍼센트포인트 차이. 이번 주 − 지난주, 소수 1자리. 줄면 음수. */
export type PctPointDelta = number;

/** YYYY-MM-DD. GenRank 측정 주는 한국 시간 일요일에 시작한다. */
export type IsoDate = string;

export type EntityKind = 'mover' | 'platform';

/** 중개 앱 비중. 분모가 0이면 platformPct와 moverPct는 null. */
export type CompositionStat = {
  totalMentions: number;
  platformMentions: number;
  moverMentions: number;
  platformPct: Pct | null;
  moverPct: Pct | null;
};

export type GlobalInsights = {
  nationalComposition: CompositionStat;
  regionalComposition: CompositionStat;
  coMentionOver50Count: number;
  coMentionTotalEdges: number;
  regionalNationalEchoPct: Pct | null;
  zeroLocalRegionCount: number;
  avgRegionPairJaccardPct: Pct | null;
};

/** 조건 하나의 중개 앱 비중. 지역 선택과 무관하다. */
export type ConditionInsight = CompositionStat & {
  slug: string;
  label: string;
  trials: number;
};

/**
 * 지역 하나의 수치. 화면에는 사용자가 고른 지역 하나만 쓴다.
 * 지역 목록·다른 지역 비교·지역 전체 합계는 화면에 쓰지 않는다.
 */
export type RegionInsight = CompositionStat & {
  slug: string;
  name: string;
  /** 전국 7개 조건 질문 어디에도 나오지 않은 브랜드(family)의 언급 건수. */
  localOnlyMentions: number;
  /** totalMentions − localOnlyMentions. */
  nationalEchoMentions: number;
  localOnlyPct: Pct | null;
  /** localOnlyMentions === 0. 언급이 0건인 지역도 true. */
  zeroLocalOnly: boolean;
};

/** 대조에 쓰는 업체 한 곳. */
export type InsightCard = {
  id: string;
  name: string;
  kind: EntityKind;
  isPlatform: boolean;
  /** 이 조건(조건이 2개면 합계)에서 언급된 답변 수. */
  mentions: number;
  trials: number;
};

/**
 * AI 원본 세 곳과 견적 세 장의 대조.
 * key 규칙: conditionKeys(conditionSlugs) 참고. 지역과 무관하다.
 */
export type RawVsSelectedDiff = {
  conditionSlugs: string[];
  /** 필터 없이 fit 순으로 뽑은 세 곳. 후보가 3곳보다 적으면 그만큼만 들어 있다. */
  rawCards: InsightCard[];
  /** selectQuotes 기본 결과(지역 없음, 중개 앱 빼기 꺼짐). */
  selectedCards: InsightCard[];
  rawPlatformCount: number;
  selectedPlatformCount: number;
  /** 세 짝 평균 동반 언급 겹침. 계산할 짝이 없으면 null. */
  rawAvgOverlapPct: Pct | null;
  selectedAvgOverlapPct: Pct | null;
  /** selected − raw. 줄면 음수. 둘 중 하나가 null이면 null. */
  overlapDeltaPct: PctPointDelta | null;
  /** 두 묶음의 업체 집합이 같으면 true. */
  sameSet: boolean;
  /** 집중 조건 플래그. sameSet과 같다(원본 세 곳과 견적 세 장이 같은 업체 집합). 이때 명세 4.3의 솔직 문구를 쓴다. */
  concentrated: boolean;
};

/** 조건 조합 키. 조건 slug를 스냅샷 conditions 배열 순서로 정렬해 '+'로 잇는다. 조건이 없으면 ''. */
export type ConditionKey = string;

export type Insights = {
  schemaVersion: 1;
  weekStart: IsoDate;
  /** 조건 slug → 조건 수치. 7개. */
  conditions: Record<string, ConditionInsight>;
  /** 지역 slug → 지역 수치. 32개. 조회용이며 화면은 고른 지역 하나만 읽는다. */
  regions: Record<string, RegionInsight>;
  /** ConditionKey → 대조. 조건 1개 7개 + 조건 2개 조합 21개 = 28개. */
  comparisons: Record<ConditionKey, RawVsSelectedDiff>;
  /**
   * 중개 앱 빼기를 켰을 때의 견적 세 장 쪽 수치. 원본 세 곳은 comparisons와 같다.
   * 지역을 고르면 셋째 장이 바뀔 수 있으므로, 그때는 insights.ts의 computeRawVsSelected를 현재 카드로 다시 부른다.
   */
  comparisonsExcludingPlatforms: Record<ConditionKey, {
    selectedCards: InsightCard[];
    selectedPlatformCount: number;
    selectedAvgOverlapPct: Pct | null;
    overlapDeltaPct: PctPointDelta | null;
    sameSet: boolean;
    concentrated: boolean;
  }>;
};

/** data/history/YYYY-MM-DD.json 은 data/snapshot.json 과 같은 형태(snapshotSchema, schemaVersion 1)다. */
export type HistorySnapshot = import('./schema').Snapshot;

export type CardChange = {
  id: string;
  name: string;
  kind: EntityKind;
  previousMentions: number | null;
  currentMentions: number | null;
  trials: number;
};

export type SelectionDiff = {
  added: CardChange[];
  removed: CardChange[];
  kept: CardChange[];
  previousPlatformPct: Pct | null;
  currentPlatformPct: Pct | null;
  /** current − previous. 한쪽이 null이면 null. */
  platformPctDelta: PctPointDelta | null;
  /** 언급 업체 집합의 1 − 자카드, 백분율. 두 집합이 모두 비면 null. */
  mentionSetChurnPct: Pct | null;
};

export type RegionSelectionDiff = {
  regionSlug: string;
  added: CardChange[];
  removed: CardChange[];
  kept: CardChange[];
  previousPlatformPct: Pct | null;
  currentPlatformPct: Pct | null;
  platformPctDelta: PctPointDelta | null;
};

/**
 * 조건 조합 하나의 주간 변화.
 * 지역을 고르지 않았으면 이 객체의 added/removed/kept를 쓴다.
 * 지역을 골랐으면 byRegion[고른 지역 slug]를 쓴다. 그 지역 항목이 없으면(셋째 장이 지역 기록으로 바뀌지 않은 경우 포함) 지역 변화 줄을 표시하지 않는다.
 */
export type ConditionWeeklyDiff = SelectionDiff & {
  conditionSlugs: string[];
  byRegion: Record<string, RegionSelectionDiff>;
};

export type WeeklyHistorySummary = {
  /** 오래된 주부터. */
  weeks: IsoDate[];
  source: 'api-history' | 'snapshots';
  /** 조건 slug → 연속한 주 사이 언급 집합 변동률(1 − 자카드)의 평균, 백분율. */
  avgChurnByCondition: Record<string, Pct>;
  byCondition: Record<string, {
    /** 가장 최근 두 주 사이 언급 집합에 새로 들어온 업체 수. */
    appearedCount: number;
    disappearedCount: number;
  }>;
};

export type WeeklyDiff = {
  schemaVersion: 1;
  /** empty: 비교할 지난주 스냅샷이 없음(옵션 B 빈 상태). compared: 지난주 스냅샷과 비교함. */
  status: 'empty' | 'compared';
  currentWeek: IsoDate;
  previousWeek: IsoDate | null;
  /** 다음 정기 갱신 날짜(화요일, KST). currentWeek + 9일. */
  nextRefreshDate: IsoDate;
  /** status가 empty일 때만 'no-previous-snapshot'. */
  emptyReason: 'no-previous-snapshot' | null;
  /** ConditionKey → 변화. empty이면 {}. */
  byCondition: Record<ConditionKey, ConditionWeeklyDiff>;
  /** 01-05 1회 보강 전에는 null. */
  weeklyHistory: WeeklyHistorySummary | null;
};

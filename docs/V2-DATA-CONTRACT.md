# GenRank V2 데이터 계약 (개발 리드 → 프론트개발)

- 작성: 개발 리드, 2026-12-31 KST
- 기준 명세: GENRANK-V2-SPEC v1 (총괄 승인)
- 기준 코드: `injaej/genrank-three-quotes` main `43dd4f9`
- 계약 브랜치: `feat/v2-insights-history` (main `43dd4f9`에서 분기)
- 타입 정의: `src/lib/v2-contract.ts` (타입만 있고 런타임 코드는 없음)
- 예시 파일: `fixtures/v2/insights.example.json`, `fixtures/v2/weekly-diff.empty.example.json`, `fixtures/v2/weekly-diff.compared.example.json`

이 문서 하나만 읽어도 프론트가 V2 화면을 만들 수 있게 썼다. 필드 이름과 타입이 이 문서와 `src/lib/v2-contract.ts`에서 다르면 타입 파일을 따른다.

## 0. 공통 규칙

- 비율(`Pct`)은 0~100 사이 숫자이고 소수 1자리로 반올림한다. JSON에서는 `4.0`이 `4`로 저장된다. 화면에는 `toFixed(1)`로 `4.0`처럼 찍는다.
- 차이(`PctPointDelta`)는 **이번 주 − 지난주** 또는 **세 장 − 원본**이고 단위는 퍼센트포인트(%p)다. 줄면 음수다.
- 날짜(`IsoDate`)는 `YYYY-MM-DD`다. GenRank 측정 주(`weekStart`)는 한국 시간 일요일에 시작한다. 현재 주는 `2026-12-27`이다.
- 업체 id는 `data/snapshot.json`의 `entities` 키(UUID)다. 이름은 `displayName`이다.
- 분모가 0이면 비율은 `null`이다. 0으로 두지 않는다. 화면은 `null`이면 그 수치 문장을 표시하지 않는다.
- **지역 수치 규칙(명세 4.2)**: 데이터 파일에는 조회를 위해 32개 지역이 모두 들어 있다. 화면에는 **사용자가 고른 지역 하나만** 읽어서 보여 준다. 지역 목록, 다른 지역과의 비교, 지역 전체 합계, 높거나 낮은 지역 목록은 어떤 화면에도 쓰지 않는다. 지역을 고르지 않았거나 "목록에 없는 지역"이면 지역 수치를 표시하지 않는다(숨긴 DOM에도 넣지 않는다). `/area/[slug]/` 페이지에서는 그 페이지의 지역을 고른 지역으로 본다.
  - 예외: 32개 지역 전체 합계 문장(“32개 지역 전체로 보면, 지역에서만 나온 이사업체 22곳 중 16곳(72.7%)은 이름에 '익스프레스'가 들어간다”)은 지역별 서열이 아닌 전체 통계라 화면과 README에 공개 허용(총괄 2027-01-01)
- 금지 어휘(순위, 최고, 추천, 숫자를 붙인 순위 표기, 랭킹, 베스트, 많이 언급된 순서)는 데이터 필드 이름과 값에도 넣지 않는다. `/history` 응답의 `rank`는 저장하지 않는다.

## 1. 통찰 수치 (근거 띠, AI 원본 뜯어보기)

### 1.1 어디서 읽나

| 용도 | 경로 | 설명 |
| --- | --- | --- |
| 타입 | `src/lib/v2-contract.ts` | `Insights`, `ConditionInsight`, `RegionInsight`, `RawVsSelectedDiff`, `InsightCard` |
| 계산 | `src/lib/insights.ts` | 순수 함수. 빌드와 브라우저가 같이 쓴다. Node 전용 API를 쓰지 않는다. |
| 예시 | `fixtures/v2/insights.example.json` | 2026-12-27 주 실제 스냅샷으로 계산한 `Insights` 전체 |

**별도 JSON 파일로 내보내지 않는다.** 이유:
1. 브라우저는 새 측정 주가 올라오면 `data/snapshot.json`을 다시 받아 세 장을 다시 그린다(`src/scripts/app.ts`). 통찰을 따로 구운 JSON으로 두면 그 순간 세 장과 통찰의 주가 어긋날 수 있다.
2. 사용자가 카드를 바꾸거나 "중개 앱 빼기"를 켜거나 지역을 고르면 세 장 쪽 겹침이 달라진다. 그래서 함수가 어차피 브라우저에 들어간다.

사용법:
- 빌드(정적 HTML): `import { buildInsights } from '../lib/insights'` 후 `buildInsights(snapshot)`. `snapshot`은 `src/lib/site-data.ts`의 것을 쓴다.
- 브라우저: 같은 `buildInsights(snapshot)`를 현재 쓰고 있는 스냅샷(빌드 때 넣은 것 또는 새로 받은 것)에 대해 부른다. 결과는 예시 JSON과 같은 형태다.
- 사용자가 카드를 바꿨거나 지역을 골랐을 때 세 장 쪽 대조: `computeRawVsSelected(snapshot, { conditionSlugs, regionSlug, excludePlatforms }, currentCardIds)`. `currentCardIds`를 넘기면 그 카드들로 세 장 쪽을 계산하고, 생략하면 `selectQuotes` 기본 결과를 쓴다. 직접 적은 카드(manual)는 id가 없으면 겹침 계산에서 빠진다.

`insights.ts`가 내보내는 함수(예정):
```ts
export function buildInsights(snapshot: Snapshot): Insights;
export function conditionKey(snapshot: Snapshot, conditionSlugs: readonly string[]): ConditionKey;
export function computeConditionComposition(snapshot: Snapshot, conditionSlugs: readonly string[]): CompositionStat;
export function computeRegionalEcho(snapshot: Snapshot, regionSlug: string): RegionInsight | null;
export function computeRawVsSelected(snapshot: Snapshot, input: SelectionInput, currentCardIds?: readonly (string | null)[]): RawVsSelectedDiff;
export function computeGlobalInsights(snapshot: Snapshot): GlobalInsights; // README 근거 자료용. 화면에는 쓰지 않는다.
export function computeWeeklyDiff(previous: Snapshot, current: Snapshot): WeeklyDiff;
```

### 1.2 `Insights` 형태

```ts
type Insights = {
  schemaVersion: 1;
  weekStart: IsoDate;
  conditions: Record<string, ConditionInsight>;   // 조건 slug → 7개
  regions: Record<string, RegionInsight>;         // 지역 slug → 32개 (조회용)
  comparisons: Record<ConditionKey, RawVsSelectedDiff>; // 28개
  comparisonsExcludingPlatforms: Record<ConditionKey, ExcludedComparison>; // 28개
};
```

**조건 조합 키(`ConditionKey`)**: 고른 조건 slug를 `snapshot.conditions` 배열 순서로 정렬해 `+`로 잇는다. 조건 1개면 slug 그대로다. 조건이 없으면 `''`이고, 이때는 기본 조건(`data/conditions.json`의 `defaultSlug`)으로 세 장을 고르는 기존 동작을 따른다. 조건 1개 7개 + 조건 2개 조합 21개 = 28개 키가 모두 들어 있다.

조건 순서(키 정렬 기준):
1. `logistics-moving-transactional-small-moving` 원룸·소형 이사
2. `logistics-moving-transactional-packing-moving` 포장이사, 가격 우선
3. `logistics-moving-best-packing-moving` 포장이사, 꼼꼼함 우선
4. `moving-companies-trusted-ko` 믿을 만한 곳 우선
5. `logistics-moving-best-storage-moving` 짐 보관이 필요한 이사
6. `moving-services-long-distance-moves-ko` 멀리 가는 이사
7. `logistics-moving-best-packing-moving-3` 반포장이사

### 1.3 조건별 중개 앱 비중 — `conditions[slug]`

```ts
type ConditionInsight = {
  slug: string;
  label: string;
  trials: number;           // 보통 24 (4주 × 6개 AI)
  totalMentions: number;    // 분모
  platformMentions: number; // 분자: kind === 'platform'인 업체 언급 합
  moverMentions: number;    // totalMentions − platformMentions
  platformPct: Pct | null;
  moverPct: Pct | null;
};
```

조건 수치는 지역 선택과 무관하다. 지역을 골라도 조건 줄은 그대로 두고 지역 줄을 하나 더한다.

예시(원룸·소형 이사):
```json
{ "slug": "logistics-moving-transactional-small-moving", "label": "원룸·소형 이사", "trials": 24,
  "totalMentions": 61, "platformMentions": 51, "moverMentions": 10, "platformPct": 83.6, "moverPct": 16.4 }
```

조건 2개를 고른 경우의 비중은 `computeConditionComposition(snapshot, [a, b])`로 구한다. 두 조건의 언급을 합쳐 계산한다(같은 업체가 두 조건에 나오면 두 번 센다. 질문별 답변 수이기 때문이다).

### 1.4 조건 × 지역별 중개 앱 비중

프론트 요청은 "조건 7개 × 지역 32곳별 중개 앱 비중(분자와 분모)"이었다. 결정: **교차 표를 따로 만들지 않는다.** 명세 3의 계산식과 4.2 화면에서 조건 비중은 조건 질문의 언급만, 지역 비중은 그 지역 질문의 언급만 쓰기 때문이다. 조건과 지역을 섞은 비중은 명세에 없다. 따라서 (조건, 지역) 조합의 수치는 아래 두 조회로 얻는다.

- 조건 쪽: `insights.conditions[conditionSlug]` → `platformMentions / totalMentions`
- 지역 쪽: `insights.regions[regionSlug]` → `platformMentions / totalMentions`

조건을 2개 골랐을 때도 지역 쪽은 바뀌지 않는다.

### 1.5 지역 수치 — `regions[slug]`

```ts
type RegionInsight = {
  slug: string;
  name: string;
  totalMentions: number;        // 분모
  platformMentions: number;     // 중개 앱 분자
  moverMentions: number;
  platformPct: Pct | null;
  moverPct: Pct | null;
  localOnlyMentions: number;    // 지역 고유 업체 언급: 전국 7개 조건 질문 어디에도 안 나온 브랜드(family)의 언급 합
  nationalEchoMentions: number; // totalMentions − localOnlyMentions
  localOnlyPct: Pct | null;
  zeroLocalOnly: boolean;       // localOnlyMentions === 0
};
```

예시(강릉시, 부산광역시):
```json
{ "slug": "gangneung", "name": "강릉시", "totalMentions": 31, "platformMentions": 29, "moverMentions": 2,
  "platformPct": 93.5, "moverPct": 6.5, "localOnlyMentions": 7, "nationalEchoMentions": 24,
  "localOnlyPct": 22.6, "zeroLocalOnly": false }
{ "slug": "busan", "name": "부산광역시", "totalMentions": 19, "platformMentions": 13, "moverMentions": 6,
  "platformPct": 68.4, "moverPct": 31.6, "localOnlyMentions": 0, "nationalEchoMentions": 19,
  "localOnlyPct": 0, "zeroLocalOnly": true }
```

문장 선택(명세 4.3):
- `zeroLocalOnly === true`: `{지역명} 질문 언급 {total}건은 모두 전국 질문에도 나온 브랜드이고, 그중 {plat}건({platPct}%)이 중개 앱입니다.`
- 그 외: `{지역명} 질문 언급 {total}건 중 {local}건({localPct}%)이 지역 고유 업체, {plat}건({platPct}%)이 중개 앱입니다.`
- `totalMentions === 0`이면 비율이 모두 `null`이다. 지역 줄을 표시하지 않는다.

### 1.6 AI 원본 세 곳과 견적 세 장 대조 — `comparisons[key]`

```ts
type InsightCard = {
  id: string;
  name: string;          // displayName
  kind: 'mover' | 'platform';
  isPlatform: boolean;   // 중개 여부
  mentions: number;      // 고른 조건에서의 언급 수(조건 2개면 합)
  trials: number;        // 고른 조건의 trials 합
};

type RawVsSelectedDiff = {
  conditionSlugs: string[];
  rawCards: InsightCard[];       // 필터 없이 fit 순으로 뽑은 세 곳. 후보가 모자라면 3개보다 적을 수 있다.
  selectedCards: InsightCard[];  // selectQuotes 기본 결과(지역 없음, 중개 앱 빼기 꺼짐)
  rawPlatformCount: number;
  selectedPlatformCount: number;
  rawAvgOverlapPct: Pct | null;
  selectedAvgOverlapPct: Pct | null;
  overlapDeltaPct: PctPointDelta | null; // selected − raw
  sameSet: boolean;
  concentrated: boolean;         // 집중 조건 플래그 = sameSet
};
```

정의:
- **AI 원본 세 곳**: `select.ts`와 같은 후보 규칙(조건 언급이 있는 mover·platform, 언급 2 이상. 2 이상인 후보가 5곳 미만이면 1 이상)과 같은 `fit = (mentions + 1) / (trials + 6)` 순서를 쓰고, 필터(중개 앱 1곳 제한, 동반 언급 감점, 같은 브랜드 제외)는 끈 채 앞의 세 곳을 고른다. 명세 6.4의 결정과 같다. 지역과 무관하다.
- **견적 세 장**: `selectQuotes` 결과. 사전 계산 값은 지역 없음, 중개 앱 빼기 꺼짐 기준이다.
- **평균 겹침**: 세 곳 중 두 곳씩 세 짝의 동반 언급 겹침률 `shared / min(nodes[a], nodes[b])` 평균. 그래프에 노드가 없는 업체는 그 짝을 계산에서 뺀다(`select.ts`의 기본값 0.5는 쓰지 않는다). 계산할 짝이 없으면 `null`.
- **집중 조건 플래그** `concentrated`: 원본 세 곳과 견적 세 장이 같은 업체 집합이면 `true`. 2026-12-27 주 단일 조건에서는 "믿을 만한 곳 우선"과 "멀리 가는 이사"가 `true`다. `true`이면 명세 4.3의 솔직 문구를 쓴다: `이 조건은 AI 답변이 세 업체에 집중돼 있습니다(평균 동반 언급 {rawOv}%). 한 장 바꾸기로 다른 업체를 넣어 보세요.`

예시(원룸·소형 이사, 줄임):
```json
{
  "conditionSlugs": ["logistics-moving-transactional-small-moving"],
  "rawCards": [
    { "id": "b2454b4c-…", "name": "짐싸", "kind": "platform", "isPlatform": true, "mentions": 12, "trials": 24 },
    { "id": "bc5f95d7-…", "name": "숨고", "kind": "platform", "isPlatform": true, "mentions": 12, "trials": 24 },
    { "id": "a0f50370-…", "name": "미소.kr", "kind": "platform", "isPlatform": true, "mentions": 9, "trials": 24 }
  ],
  "selectedCards": [
    { "id": "b2454b4c-…", "name": "짐싸", "kind": "platform", "isPlatform": true, "mentions": 12, "trials": 24 },
    { "id": "b5becc7e-…", "name": "국가대표로지스", "kind": "mover", "isPlatform": false, "mentions": 3, "trials": 24 },
    { "id": "0f2f99cf-…", "name": "로젠 이사", "kind": "mover", "isPlatform": false, "mentions": 3, "trials": 24 }
  ],
  "rawPlatformCount": 3, "selectedPlatformCount": 1,
  "rawAvgOverlapPct": 51.7, "selectedAvgOverlapPct": 4, "overlapDeltaPct": -47.7,
  "sameSet": false, "concentrated": false
}
```

2026-12-27 주 단일 조건 값(명세 표와 일치 확인):

| 조건 | 원본 중개 앱 | 원본 평균 겹침 | 세 장 중개 앱 | 세 장 평균 겹침 | concentrated |
| --- | --- | --- | --- | --- | --- |
| 원룸·소형 이사 | 3 | 51.7 | 1 | 4.0 | false |
| 포장이사, 가격 우선 | 1 | 75.2 | 1 | 61.0 | false |
| 포장이사, 꼼꼼함 우선 | 0 | 92.0 | 1 | 75.2 | false |
| 짐 보관이 필요한 이사 | 0 | 60.0 | 0 | 51.3 | false |
| 반포장이사 | 1 | 75.2 | 1 | 61.0 | false |
| 믿을 만한 곳 우선 | 0 | 92.0 | 0 | 92.0 | true |
| 멀리 가는 이사 | 0 | 86.6 | 0 | 86.6 | true |

### 1.7 중개 앱 빼기를 켰을 때 — `comparisonsExcludingPlatforms[key]`

```ts
type ExcludedComparison = {
  selectedCards: InsightCard[];
  selectedPlatformCount: number;
  selectedAvgOverlapPct: Pct | null;
  overlapDeltaPct: PctPointDelta | null;
  sameSet: boolean;
  concentrated: boolean;
};
```
원본 세 곳은 `comparisons[key].rawCards`를 그대로 쓴다(원본은 필터 없음).

### 1.8 지역을 골랐거나 카드를 바꿨을 때

셋째 장은 지역 기록에서 올 수 있고, "한 장 바꾸기"와 직접 입력도 세 장을 바꾼다. 이때 세 장 쪽 수치는 사전 계산 값과 다를 수 있다. `computeRawVsSelected(snapshot, input, currentCardIds)`에 화면에 있는 카드 id 세 개를 넘겨 다시 계산한다. 반환 형태는 `RawVsSelectedDiff`와 같다. 지역 기록에서 온 카드의 `mentions`는 그 지역 질문의 언급 수이고 `trials`는 그 지역 질문의 trials다.

## 2. 주간 기록 — `data/history/YYYY-MM-DD.json`

- 파일 이름의 날짜는 그 스냅샷의 `weekStart`다. 예: `data/history/2026-12-27.json`.
- 내용은 `data/snapshot.json`과 **같은 형태**다(`snapshotSchema`, `schemaVersion: 1`). 따로 줄이지 않는다.
- 보존: 최근 **8개** 파일만 둔다. 그보다 오래된 파일은 수집 때 지운다.
- 쌓이는 방식: 새 측정 주 스냅샷을 쓰기 직전에, 기존 `data/snapshot.json`이 `mode === 'live'`이고 `weekStart`가 새 주보다 앞서면 그 파일을 `data/history/{기존 weekStart}.json`으로 복사한다. API 호출은 늘지 않는다.
- 현재 주의 스냅샷은 `data/history/`에 넣지 않는다. 현재 주는 `data/snapshot.json`이다.
- 오늘은 `data/history/`가 없다. 첫 파일은 2027-01-05 정기 갱신 때 `data/history/2026-12-27.json`으로 생긴다.
- 프론트는 이 파일을 직접 읽지 않아도 된다. 화면용 비교 결과는 `data/weekly-diff.json`에 있다.

## 3. 주간 변화 — `data/weekly-diff.json`

### 3.1 누가 계산하나

**백엔드가 계산한다.** 조건 조합별로 새로 들어온 곳(`added`), 빠진 곳(`removed`), 그대로 남은 곳(`kept`), 언급 건수 변화, 중개 앱 비중 변화(`platformPctDelta`), 언급 집합 변동률(`mentionSetChurnPct`)을 모두 `weekly-diff.json`에 넣는다. 지역을 고른 경우의 세 장 변화도 조건 조합 아래 `byRegion`에 넣는다. 프론트는 읽어서 문장으로 옮기기만 하면 된다.

비교 대상 세 장은 **기본 선택 결과**(`selectQuotes`, 중개 앱 빼기 꺼짐)다. 사용자가 바꾼 카드는 비교하지 않는다. 재방문 알림(명세 5.2)은 `localStorage`의 `savedCardIds`와 이번 주 기본 세 장을 프론트가 비교한다.

### 3.2 전달 경로

- 저장소: `data/weekly-diff.json`
- 브라우저: 빌드가 `public/data/weekly-diff.json`으로 복사한다(`scripts/copy-snapshot.mjs`). 주소는 `withBase('data/weekly-diff.json')`이고, 스냅샷과 같은 방식으로 `fetch`한다. `public/data/weekly-diff.json`은 git에 넣지 않는다.
- 빌드 때 정적 HTML에 넣으려면 `import weeklyDiff from '../../data/weekly-diff.json'`로 읽어도 된다.
- 파일이 아직 없을 수 있는 기간을 위해, 빌드 단계에서 파일이 없으면 3.4의 빈 상태 객체를 만들어 쓴다. 이 처리는 개발 리드가 복사 스크립트에 넣는다.

### 3.3 형태

```ts
type CardChange = {
  id: string;
  name: string;
  kind: 'mover' | 'platform';
  previousMentions: number | null; // 지난주 세 장에 없었으면 null
  currentMentions: number | null;  // 이번 주 세 장에 없으면 null
  trials: number;
};

type SelectionDiff = {
  added: CardChange[];    // 이번 주 세 장 순서
  removed: CardChange[];  // 지난주 세 장 순서
  kept: CardChange[];     // 이번 주 세 장 순서
  previousPlatformPct: Pct | null;
  currentPlatformPct: Pct | null;
  platformPctDelta: PctPointDelta | null;
  mentionSetChurnPct: Pct | null; // 언급 업체 집합의 (1 − 자카드) × 100. 두 집합이 모두 비면 null
};

type RegionSelectionDiff = Omit<SelectionDiff, 'mentionSetChurnPct'> & { regionSlug: string };

type ConditionWeeklyDiff = SelectionDiff & {
  conditionSlugs: string[];
  byRegion: Record<string, RegionSelectionDiff>;
};

type WeeklyHistorySummary = {
  weeks: IsoDate[];                  // 오래된 주부터
  source: 'api-history' | 'snapshots';
  avgChurnByCondition: Record<string, Pct>; // 조건 slug → 연속한 주 사이 언급 집합 변동률 평균
  byCondition: Record<string, { appearedCount: number; disappearedCount: number }>; // 최근 두 주 사이
};

type WeeklyDiff = {
  schemaVersion: 1;
  status: 'empty' | 'compared';
  currentWeek: IsoDate;
  previousWeek: IsoDate | null;
  nextRefreshDate: IsoDate;
  emptyReason: 'no-previous-snapshot' | null;
  byCondition: Record<ConditionKey, ConditionWeeklyDiff>;
  weeklyHistory: WeeklyHistorySummary | null;
};
```

- `byCondition`의 키는 1.2의 `ConditionKey`와 같다(28개).
- `byRegion`에는 **지난주나 이번 주 셋째 장이 그 지역 기록에서 온 지역만** 들어간다. 키가 없으면 그 지역을 골랐을 때의 세 장은 지역 없는 세 장과 같으므로 `added/removed/kept`는 조건 쪽 값을 쓴다. 지역 중개 앱 비중 변화는 키가 없을 때도 필요할 수 있는데, 그 경우 지역 변화 줄은 표시하지 않는다.
- 지역 항목의 `previousPlatformPct/currentPlatformPct`는 그 지역 질문의 중개 앱 비중이다.
- 조건 항목의 중개 앱 비중은 그 조건(조합)의 언급으로 계산한다.
- `mentionSetChurnPct`는 조건 질문에서 한 번이라도 언급된 업체 집합을 지난주와 이번 주 사이에 비교한 값이다.
- `weeklyHistory`는 2027-01-05 1회 보강 전에는 `null`이다. 보강 뒤에는 `source: 'api-history'`로 채워진다. `/history`는 언급 여부만 주므로 이 요약에는 언급 건수와 중개 비중이 없다.

### 3.4 1주차 빈 상태 — **옵션 B**

결정: 2027-01-05 전 첫 배포는 명세 5.1의 **옵션 B**(빈 상태 안내)로 한다.

근거:
1. 총괄 지시로 `/history` 8건 보강은 2027-01-05에 한 번만 실행한다. 그 전에는 추가 API 호출을 하지 않으므로 옵션 A에 필요한 주간 이력이 없다.
2. 2027-01-05 정기 갱신 때는 새 주 스냅샷이 생기고 `2026-12-27` 스냅샷이 `data/history/`에 보존된다. 그래서 그날부터는 실제 스냅샷 두 개로 `status: 'compared'`가 되고, 세 장 교체와 중개 비중 변화를 모두 보여 줄 수 있다. 옵션 A의 `/history`는 언급 여부만 주므로 언급 건수(`10/24 → 12/24`)와 중개 비중 변화를 만들 수 없다.
3. 이번 주(2026-W53) 사용량은 48/60이라 남은 12건 안에서 8건을 쓸 수는 있지만, 위 지시와 한도 안전 때문에 쓰지 않는다.

빈 상태 파일(오늘 기준, `fixtures/v2/weekly-diff.empty.example.json`과 같음):
```json
{
  "schemaVersion": 1,
  "status": "empty",
  "currentWeek": "2026-12-27",
  "previousWeek": null,
  "nextRefreshDate": "2027-01-05",
  "emptyReason": "no-previous-snapshot",
  "byCondition": {},
  "weeklyHistory": null
}
```

빈 상태 문구(명세 5.1 옵션 B): `2026-12-27 주부터 주간 변화를 기록합니다. 다음 갱신(2027-01-05 화)부터 지난주와 달라진 세 장이 열립니다.` 날짜는 `currentWeek`와 `nextRefreshDate`에서 가져온다.

### 3.5 다음 갱신 날짜

`nextRefreshDate`: 다음 정기 갱신 날짜(화요일, KST). `currentWeek + 9일`이다. `2026-12-27` → `2027-01-05`. 갱신이 늦어져도 이 값은 측정 주 기준으로 계산한다.

### 3.6 비교 상태 예시

`fixtures/v2/weekly-diff.compared.example.json`. 지난주 스냅샷은 합성한 것이다(원룸·소형 이사의 지난주 언급을 다이사 5, 로젠 이사 1로 바꿈). `byRegion`은 강릉시·부산광역시만 남겼다. 실제 파일에는 `_exampleNote`가 없다.

```json
{
  "schemaVersion": 1,
  "status": "compared",
  "currentWeek": "2026-12-27",
  "previousWeek": "2026-12-20",
  "nextRefreshDate": "2027-01-05",
  "emptyReason": null,
  "byCondition": {
    "logistics-moving-transactional-small-moving": {
      "conditionSlugs": ["logistics-moving-transactional-small-moving"],
      "added":   [{ "id": "0f2f99cf-…", "name": "로젠 이사", "kind": "mover", "previousMentions": null, "currentMentions": 3, "trials": 24 }],
      "removed": [{ "id": "9c89c317-…", "name": "통인 익스프레스", "kind": "mover", "previousMentions": 2, "currentMentions": null, "trials": 24 }],
      "kept": [
        { "id": "b2454b4c-…", "name": "짐싸", "kind": "platform", "previousMentions": 12, "currentMentions": 12, "trials": 24 },
        { "id": "b5becc7e-…", "name": "국가대표로지스", "kind": "mover", "previousMentions": 3, "currentMentions": 3, "trials": 24 }
      ],
      "previousPlatformPct": 86.9,
      "currentPlatformPct": 83.6,
      "platformPctDelta": -3.3,
      "mentionSetChurnPct": 0,
      "byRegion": {
        "gangneung": {
          "regionSlug": "gangneung",
          "added": [], "removed": [],
          "kept": [
            { "id": "b2454b4c-…", "name": "짐싸", "kind": "platform", "previousMentions": 12, "currentMentions": 12, "trials": 24 },
            { "id": "b5becc7e-…", "name": "국가대표로지스", "kind": "mover", "previousMentions": 3, "currentMentions": 3, "trials": 24 },
            { "id": "21841db2-…", "name": "로젠이사 507팀", "kind": "mover", "previousMentions": 2, "currentMentions": 2, "trials": 24 }
          ],
          "previousPlatformPct": 93.5, "currentPlatformPct": 93.5, "platformPctDelta": 0
        }
      }
    }
  },
  "weeklyHistory": null
}
```

표시 예: `로젠 이사 3/24`는 `currentMentions/trials`다. 그대로 남은 곳은 `previousMentions/trials → currentMentions/trials`로 쓴다.

## 4. 프론트 작업 기준과 main 반영 시점

- 프론트는 **`feat/v2-insights-history` 브랜치**를 기준으로 시작한다. 이 브랜치의 첫 커밋에 `src/lib/v2-contract.ts`와 `fixtures/v2/*.json`이 들어 있다.
- 기준 main은 `43dd4f9`다.
- `insights.ts` 구현, `data/weekly-diff.json` 생성, 복사 스크립트 변경은 같은 브랜치에 이어서 올린다. 그 전까지 프론트는 타입 파일과 예시 JSON으로 화면을 만들고, 함수 호출 자리는 `buildInsights` 이름으로 비워 두면 된다.
- main 반영: 이 PR은 품질검수 PASS와 총괄 병합 결정 뒤에 main에 들어간다. 날짜는 아직 정해지지 않았다. 프론트 PR은 이 브랜치 위에 쌓거나, 이 PR이 main에 들어간 뒤 main을 기준으로 맞춘다. 개발 리드는 이 PR을 병합하지 않는다.

## 5. 프론트개발 안정성 PR #5와 겹치는 파일

확인 시각 2026-12-31 14:40 KST. 프론트개발 안정성 작업은 PR #5(https://github.com/injaej/genrank-three-quotes/pull/5, 브랜치 `feat/resubmit-polish`, head `9fd040f`)로 열렸고, 이후 main `ab15f4d`에 병합됐다. `gh pr view 5 --json files`로 확인한 파일은 다음과 같다.

PR #5 변경 파일:
`README.md`, `docs/screenshots/live-1440.png`, `docs/screenshots/live-390.png`, `scripts/smoke-reliability.mjs`(새 파일), `src/components/Workspace.astro`, `src/layouts/Layout.astro`, `src/lib/freshness.ts`, `src/lib/reliability.ts`(새 파일), `src/scripts/app.ts`, `src/scripts/decision.ts`, `src/scripts/request-form.ts`, `src/scripts/result-image.ts`, `src/styles/global.css`, `tests/reliability.test.ts`(새 파일)

개발 리드 변경 파일(`feat/v2-insights-history`):
`src/lib/insights.ts`(새 파일), `src/lib/v2-contract.ts`, `tests/insights.test.ts`(새 파일), `tests/weekly-history.test.ts`(새 파일), `tests/history-backfill.test.ts`(새 파일), `fixtures/v2/*`(새 파일), `data/weekly-diff.json`(새 파일), `scripts/history.ts`(새 파일), `scripts/build-weekly-diff.ts`(새 파일), `scripts/collect-history.ts`(새 파일), `scripts/collect.ts`, `scripts/genrank.ts`, `scripts/git-usage.ts`, `scripts/copy-snapshot.mjs`, `src/lib/schema.ts`, `src/lib/budget.ts`, `.github/workflows/refresh.yml`, `.gitignore`, `tests/workflow.test.ts`, `docs/V2-DATA-CONTRACT.md`(새 파일)

**겹치는 파일: 없음.**

주의할 점:
- 명세 BE-5는 `README.md`의 API 경로 갱신을 적고 있지만 README는 PR #5가 수정한다. 개발 리드는 README를 고치지 않고, 필요한 설명은 이 문서에 둔다.
- 브라우저는 `data/weekly-diff.json`을 따로 받는다(`withBase('data/weekly-diff.json')`). `src/scripts/app.ts`는 PR #5가 크게 수정하므로 개발 리드는 고치지 않는다. 받는 코드는 프론트가 자기 변경 안에서 넣는다.
- `src/lib/schema.ts`에는 `weeklyDiffSchema`를 더하기만 하고 기존 `snapshotSchema`는 바꾸지 않는다.

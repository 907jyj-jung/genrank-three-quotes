![데스크톱 1440px 화면: 이사 조건을 고르고 견적 문의처 세 장을 보는 작업 화면](docs/screenshots/live-1440.png)
![모바일 390px 화면: 이사 조건을 고르고 견적 문의처 세 장을 보는 작업 화면](docs/screenshots/live-390.png)

# 이사 견적 세 장

[![Refresh and deploy](https://github.com/injaej/genrank-three-quotes/actions/workflows/refresh.yml/badge.svg)](https://github.com/injaej/genrank-three-quotes/actions/workflows/refresh.yml)

이사 조건을 고르면 최근 4주 AI 답변의 언급 기록에서 견적 문의처 세 곳을 골라 줍니다. 같은 내용으로 견적을 물어보고, 업체마다 들은 금액과 작업 조건을 적어 비교할 수 있습니다. 매주 화요일 10:17 KST에 GitHub Actions가 주간 GenRank 기록을 새로 수집하고 정적 사이트를 다시 빌드해 배포합니다.

출처: [GenRank.com](https://www.genrank.com/ko-kr/c/services-logistics-moving)

GenRank.com은 AI 서비스의 답변을 센 기록이며 업체의 품질을 보증하지 않습니다. 세 곳을 고른 규칙은 이 앱이 만든 것입니다.

## 페이지 예시

- 조건 페이지 (포장이사, 가격 우선): https://injaej.github.io/genrank-three-quotes/move/logistics-moving-transactional-packing-moving/
- 지역 페이지 (부산광역시): https://injaej.github.io/genrank-three-quotes/area/busan/
- 업체 기록 페이지 (Allvan): https://injaej.github.io/genrank-three-quotes/mover/allvan/

## V2 화면 미리보기 (근거 띠, AI 원본 뜯어보기, 주간 변화)

![데스크톱 1440px V2 화면: 근거 띠와 AI 원본 뜯어보기 사본 용지 및 검수 도장](docs/design/v2-raw-compare-1440.png)
![모바일 390px V2 화면: 근거 띠와 AI 원본 뜯어보기 사본 용지 및 검수 도장](docs/design/v2-raw-compare-390.png)

전체 6장 실측 화면(기본, AI 원본 뜯어보기, 지난주와 달라진 세 장 × 1440px/390px)은 docs/design/에 있습니다.

## 사용 흐름

1. 이사 조건을 최대 두 개 고릅니다. 출발 지역을 고르면 셋째 장에 지역 기록을 우선 사용합니다. 중개 앱을 뺄 수도 있습니다.
2. 각 장에서 측정 주와 GenRank 원본을 확인합니다. 업체를 바꾸거나 아는 업체를 직접 넣고, 필요한 전화번호를 적어 둡니다.
3. 견적 요청서의 날짜, 출발 동네, 도착 동네, 집 크기를 입력합니다. 자동으로 만든 문장을 수정하고 복사할 수 있습니다. 브라우저가 공유를 지원하면 메시지로 보낼 수 있습니다.
4. 통화 비교표에 기본 금액과 추가 금액을 적습니다. 추가 금액이 없으면 ‘없음’을 표시해야 합계를 계산합니다. 업체를 바꾸면 그 장의 전화번호와 통화 기록을 지웁니다.
5. 한 업체로 정한 뒤 이사 날짜와 방문 견적 날짜를 캘린더 파일로 받거나 비교 결과를 이미지로 저장합니다.

입력은 브라우저의 로컬 저장소에 남습니다. 저장을 사용할 수 없는 브라우저에서도 진행 중인 작업은 계속할 수 있습니다.

## 안정성

첫 화면의 기본 이사 조건, 견적 용지 세 장, 근거 문장은 정적 HTML에 포함됩니다. 자바스크립트가 실행되면 첫 화면에 저장된 조건과 작업 내용을 먼저 복원합니다.

1. **빈 결과 안내**는 `src/lib/reliability.ts`의 `emptyResultNotice`가 만듭니다. `src/lib/render-sheets.ts`의 `renderSheets`는 조건이 없거나 일치한 문의처가 0곳이면 `#sheet-empty-state`에 안내를 표시합니다. 조건을 고르거나, 적용 중인 지역과 중개 앱 필터를 풀거나, 아는 업체를 직접 넣을 수 있습니다.
2. **응답 지연 안내**는 `src/lib/reliability.ts`의 `SLOW_RESPONSE_MS`와 `slowResponseNotice`를 사용합니다. `src/scripts/app.ts`의 `loadSnapshot`은 800ms에 불러오는 중임을 알리고, 1500ms에 `#snapshot-status[data-state="slow"]`에서 현재 화면으로 작업을 이어갈 수 있다고 알립니다.
3. **데이터 파일·요청 실패와 재시도**는 `src/lib/reliability.ts`의 `snapshotErrorNotice`와 `failActionState`로 안내합니다. `src/scripts/app.ts`의 `loadSnapshot`은 요청이나 데이터 읽기에 실패하면 `#snapshot-status[data-state="error"]`와 `#snapshot-retry`를 표시합니다. 다시 불러오기에 성공하면 안내가 닫힙니다.
   - 로컬 저장소에 접근할 수 없거나 용량이 부족하거나 기록이 손상되면 `src/scripts/app.ts`의 `showStorageIssue`가 `#storage-warning`에 상태를 표시합니다. `#storage-retry`에서 다시 읽거나 저장할 수 있고, 손상된 기록은 `#storage-clear`에서 지울 수 있습니다.
   - PNG 이미지와 ICS 일정 파일을 만들지 못하면 `src/scripts/decision.ts`의 `bindDecision` 안에서 `saveImage` 또는 `calendar`가 `#decision-status`에 안내합니다. `#decision-retry`는 실패한 작업을 다시 실행합니다.
   - 요청서 공유에 실패하면 `src/scripts/request-form.ts`의 `bindRequest` 안에서 `runShare`가 `#request-status`와 `#share-retry`를 표시합니다.

## 디자인

`src/layouts/Layout.astro`에서 글꼴과 공통 스타일을 불러옵니다. `src/styles/tokens.css`와 `src/styles/global.css`는 제목, 업체명, 검수 도장에 `Do Hyeon` 400을, 본문과 표에는 `Gothic A1` 400과 600을 적용합니다. 표와 본문의 수치는 `font-variant-numeric: tabular-nums`로 자릿수 폭을 맞춥니다.

`src/styles/tokens.css`의 여섯 색은 바탕 `--kraft: #D7B48A`, 용지 `--paper: #F3E3C3`, 글자와 테두리 `--ink: #1F2A36`, 링크와 주요 버튼 `--carbon: #1F4E9A`, 선택 표시 `--tape: #F2C230`, 검수 도장과 오류 글자 `--stamp: #9B2C22`입니다. 원본 대조 패널의 사본 용지는 `src/styles/global.css`에서 `rgba(31, 42, 54, 0.05)` 틴트와 `1.5px dashed var(--ink)` 테두리만 사용합니다.

좌우 여백은 `--gutter: 16px`, 본문 최대 폭은 `--content-width: 1120px`입니다. 견적 용지를 한 장씩 옆으로 밀어 겹쳐 보이게 하는 단차는 `--sheet-step: 8px`입니다. 800px 이상에서는 좌우 여백이 32px, 단차가 16px로 늘어납니다. 주요 안쪽 여백은 8px / 12px / 16px / 24px이며 요소 사이 간격은 8px / 16px / 24px / 32px을 기준으로 잡습니다.

`src/styles/global.css`의 `@media (min-width: 800px)`에서는 조건과 견적 용지를 좌우로 배치하고, `@media (max-width: 430px)`에서는 더 좁은 화면에 맞춰 간격을 줄입니다. 390px 화면에서는 `src/components/Workspace.astro`의 조건 `<details id="condition-details">`가 기본으로 접혀 있습니다. 기본 근거 띠는 두 줄 이내에 머물고 원본 대조와 주간 변화 패널은 닫혀 있어 첫 견적 용지가 첫 화면에 보입니다. 하단에는 `.mobile-request` 요청서 버튼이 고정됩니다. 모든 버튼의 최소 높이는 44px이며 가로 넘침은 0px입니다.

견적 용지의 단차, 사본 테두리, 검수 도장을 코드로 구현했습니다. `tests/design-discipline.test.ts`는 여섯 색 토큰과 함께 그라데이션(`linear-gradient`, `radial-gradient`, `conic-gradient`), 글래스모피즘(`backdrop-filter`), 이모지 아이콘, 균일 카드 격자(`repeat(auto-fit`, `repeat(auto-fill`), 차트·KPI 숫자 상자용 라이브러리의 미사용을 자동으로 검증합니다.

## 선정 규칙

- 첫 장은 고른 질문에서 언급 비중이 높은 곳을 고릅니다. 두 조건이면 두 질문의 언급 수와 답변 수를 합칩니다. 언급 2회 이상 후보가 5곳 미만이면 1회 언급된 후보까지 봅니다.
- 둘째 장은 언급 비중이 높은 후보군 중 첫 장과 같은 답변에 덜 등장한 곳을 고릅니다. 셋째 장은 선택 지역에서 2회 이상 언급된 업체를 우선하고, 후보가 부족하면 공동 언급이 덜 겹치는 전국 업체를 고릅니다.
- 한 브랜드군은 한 장만 넣고 중개 앱은 최대 한 곳까지 넣습니다. 업체 유형과 브랜드군은 제작자가 업체 소개와 공식 사이트를 확인해 `data/brands.json`에 분류했습니다. 제외(exclude) 항목에는 `note`에 사유를 적습니다.
- `data/brands.json`의 업체 ID, 브랜드군 별칭, 이름 규칙, 상위 업체 어디에도 해당하지 않는 업체는 `unreviewed`로 보고 세 장 후보에서 뺍니다. 검토하지 않은 업체 목록은 Actions 실행 요약(Summary)에 남습니다.
- 서울은 별도 지역 측정이 없습니다. 측정이 없는 출발 지역에서는 전국 기록을 씁니다. 지역 기록과 인용은 가능성을 확인하는 자료이며 가격과 제공 서비스는 업체에 직접 문의해야 합니다.

## 주간 데이터와 빌드

GitHub Actions가 주 1회, 매주 화요일 10:17 KST에 GenRank API에서 주간 데이터를 수집합니다. 수집기가 언급 수, 공동 언급, 원본 링크와 인용 일부를 `data/snapshot.json`으로 저장합니다. Astro는 이 스냅샷으로 정적 HTML, 공유 이미지, 사이트맵을 생성합니다. 브라우저가 읽는 데이터는 사이트와 함께 배포된 스냅샷입니다. 키는 수집기에만 전달합니다.

아래 경로의 공통 접두사는 `/api/v2`입니다.

| 경로 | 가져오는 데이터 | 기본 계획 비용 |
| --- | --- | ---: |
| `/runs` | 완료된 전국 측정 주 | 1 |
| `/categories/services-logistics-moving/questions` | 이사 카테고리 활성 질문 | 1 |
| `/categories/services-logistics-moving/graph` | 업체 공동 언급 집계 | 1 |
| `/regions` | 공개 측정 지역 | 1 |
| `/questions/results` | 전국 질문 8개와 지역 질문 32개의 최근 4주 집계 | 40 |
| `/entities/{id}` | 업체 이름, 웹사이트 등 상세 정보 | 4~6 |

- 수집은 주 1회이고, 한 번에 위 표의 경로만 호출합니다. 업체 상세 `/entities/{id}`는 회당 4~6곳입니다. 상세가 없는 상위 업체를 최대 4곳 받고, 받은 지 4주가 지난 상세를 합쳐 최대 6곳까지 갱신합니다.
- `/methodology`와 `/categories/{key}/rankings`는 호출하지 않습니다. 방법론 버전과 업체 목록은 `/questions/results` 응답의 `methodology_version`과 `entities`에서 얻고, 앱은 순위를 쓰지 않습니다.
- API 한도는 분당 10건, 하루 100건, 한 달 1,000건입니다. 앱은 분당 8건, 하루 60건, 한 달 400건 이내로 계획합니다.
- 기본 주간 계획은 `1 + 1 + 1 + 1 + 8 + 32 + 4~6 = 48~50`건입니다. 재시도를 포함한 주간 실행 상한 60건은 하루 계획 60건 이하입니다. 4.3주 기준 `60 × 4.3 = 258`건, 5주 기준 `60 × 5 = 300`건이므로 두 경우 모두 월 계획 400건 이하입니다.
- 모든 API 요청은 `language=ko`를 사용합니다. 견적 문의처 선정에는 `status: active`인 질문만 포함합니다.
- 결과 요청을 묶어도 `/questions/results`는 질문 수만큼 차감되고, `304 Not Modified` 응답도 차감됩니다. 호출 사이에는 최소 7.5초를 둡니다.
- 주간 상한 60건은 실행 한 번이 아니라 **한국 시간 기준 ISO 주 전체의 누적**입니다. 사용량은 `data/usage.json`에 ISO 주별로 기록하며, 로컬 동시 실행은 `.usage.lock` 잠금 파일로 막고 워크플로는 하나의 concurrency 그룹(`cancel-in-progress: false`)으로 직렬화합니다.
- 예약 실행과 수동(`force`) 실행 모두 첫 호출 전에 남은 예산을 확인합니다. 남은 양이 최대 계획 50건보다 적으면 한 번도 호출하지 않고 종료 코드 `42`로 끝나며, 워크플로는 수집만 건너뛰고 기존 스냅샷으로 빌드·배포를 계속합니다.
- `data/usage.json`이 없거나 손상되었거나, 기록 시각(`updatedAt`)과 ISO 주가 어긋나거나, 미래 주가 기록되어 있거나, 잠금이 잡혀 있으면 한 번도 호출하지 않고 종료 코드 `43`으로 실패합니다.
- 워크플로 수집(`--push-reservation`)은 첫 API 호출 전에 계획 예약량을 `data/usage.json`만 커밋해 `origin main`에 먼저 push합니다. 이 예약 push가 실패하면 API를 호출하지 않고 종료 코드 `43`으로 워크플로를 중단하며, 강제 push나 `pull --rebase`로 다른 실행의 장부를 덮어쓰지 않습니다. 수집이 끝나면 성공·실패와 관계없이 실제 사용량으로 장부를 갱신하고, 실패 시 기존 스냅샷을 복원합니다.
- 한 주의 누적이 60건을 넘지 않으므로 하루 사용량도 60건 이하입니다. 월요일부터 일요일(KST)이 한 주입니다.
- 이전 스냅샷이 이미 현재 측정 주이면 `/runs` 1건만 쓰고 끝나며, 픽스처 스냅샷이면 라이브 수집을 진행합니다.

## 데이터 갱신

아래 링크는 병합 커밋 [`b0720c6`](https://github.com/injaej/genrank-three-quotes/commit/b0720c67a9ab5614f5b513e7f09910aa69501a4b)에 고정되어 있습니다.

- **새 주 감지:** 완료된 전국 측정 중 가장 최근 주의 `week_start`를 현재 스냅샷과 비교합니다. 같은 주이거나 더 이전 주이면 기존 스냅샷을 유지합니다. 같은 주는 `force` 실행에서만 다시 수집합니다. [기존 스냅샷 유지 조건](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L72-L75), [측정 주 비교](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L155-L161)
- **수집:** 질문 목록, 공동 언급, 지역 목록, 전국·지역 질문 결과와 업체 상세 정보를 받아 스키마로 검증합니다. [응답 검증](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L50-L70), [데이터 수집](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L162-L194)
- **응답 저장:** API 응답을 스냅샷으로 변환하고 검증한 뒤, 비밀 값이 없는지 확인하여 `data/snapshot.json`에 저장합니다. 원본 응답 전체를 따로 저장하지는 않습니다. [스냅샷 생성](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/build-snapshot.ts#L158-L311), [스냅샷 검증](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L197-L200), [스냅샷 저장](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L211), [임시 파일을 이용한 파일 교체](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/history.ts#L9-L19). 워크플로가 저장한 데이터를 저장소에 커밋하고 push합니다. [`scripts/git-usage.ts`](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/git-usage.ts#L119-L183)
- **8주 보존:** 새 주의 라이브 스냅샷을 쓰기 전에 이전 라이브 스냅샷을 `data/history/YYYY-MM-DD.json`에 보관합니다. 저장 후 이력 파일 중 최근 8개만 남깁니다. [`scripts/history.ts`](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/history.ts#L34-L48), [수집 과정의 이전 스냅샷 보관](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L206-L210), [저장 후 이력 정리](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect.ts#L212)
- **weekly-diff 생성:** 현재 스냅샷과 가장 최근의 이전 스냅샷을 비교해 `data/weekly-diff.json`을 만듭니다. 이전 스냅샷이 없으면 `status: "empty"`로 기록합니다. [이전 스냅샷 읽기](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/history.ts#L50-L56), [`scripts/build-weekly-diff.ts`](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/build-weekly-diff.ts#L12-L40), [빈 상태와 비교 계산](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/src/lib/insights.ts#L256-L307). 빌드 시 이 파일을 `public/data/weekly-diff.json`으로 복사합니다. [`scripts/copy-snapshot.mjs`](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/copy-snapshot.mjs#L8-L17)
- **2027-01-05 보강:** KST 기준 2027-01-05에만 `/history`를 8회 호출하여 `data/weekly-history.json`을 저장합니다. 호출 전에 `data/history-backfill-attempt.json`을 기록하며, 완료 또는 시도 기록이 있으면 다시 실행하지 않습니다. 호출 간격 대기 후에도 요청 직전에 날짜를 다시 확인합니다. [시작 날짜와 중복 실행 확인](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect-history.ts#L114-L120), [호출 전 시도 기록](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect-history.ts#L139-L147), [이력 수집과 저장](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect-history.ts#L150-L163), [전송 전 날짜 확인](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/collect-history.ts#L32-L44), [대기 후 전송](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/scripts/genrank.ts#L69-L89)

### 워크플로 단계

[예약 실행](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L4-L5)은 매주 화요일 10:17 KST에 시작하며, [수동 실행](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L6-L11)도 가능합니다. [main push](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L12-L22)로 시작한 실행은 수집 단계를 건너뜁니다.

| 순서 | `.github/workflows/refresh.yml` 단계 | 내용 |
| --- | --- | --- |
| 1 | [Collect weekly snapshot](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L49-L83) | 주간 스냅샷 수집, 이전 스냅샷 보관, 이력 정리 |
| 2 | [Backfill weekly history](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L84-L91) | 2027-01-05 이력 보강 |
| 3 | [Build weekly diff](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L92-L104) | `data/weekly-diff.json` 생성 |
| 4 | [Commit snapshot and usage](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L105-L111) | 데이터와 사용량을 커밋하고 push |
| 5 | [빌드와 아티팩트 업로드](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L112-L117) | 정적 사이트 빌드, 비밀 값 검사, Pages 아티팩트 업로드 |
| 6 | [Deploy to GitHub Pages](https://github.com/injaej/genrank-three-quotes/blob/b0720c67a9ab5614f5b513e7f09910aa69501a4b/.github/workflows/refresh.yml#L118-L127) | GitHub Pages 배포 |

## 로컬 실행

Node.js 22 이상이 필요합니다. Windows에서는 아래 명령의 `npm`을 `npm.cmd`로 실행합니다.

`GENRANK_API_KEY` 환경변수가 없으면 `npm run collect`는 `fixtures/`의 데이터로 동작합니다. `--fixtures`를 주면 키가 있는 환경에서도 픽스처를 사용합니다. `fixtures/`에는 순위와 점수 필드를 뺀 최소 데이터만 있습니다. `npm run build`는 데이터 입력으로 항상 `data/snapshot.json`만 읽으며 네트워크로 데이터를 가져오지 않습니다.

```sh
npm ci
npm run collect -- --fixtures
npm run dev
```

개발 서버가 표시한 주소 뒤에 `/genrank-three-quotes/`를 붙여 작업 화면을 엽니다. 설치된 크로미엄으로 정적 빌드를 점검하려면 아래 명령을 사용합니다. 브라우저 스모크 검사는 별도로 실행하며 캡처는 `docs/design/`에 남습니다.

```sh
npm run typecheck
npm test
npm run build
npm run check:secrets
node scripts/smoke.mjs
node scripts/smoke-v2.mjs
```

## 키와 GitHub Pages 배포

1. GitHub 저장소의 **Settings → Secrets and variables → Actions**에서 `GENRANK_API_KEY`를 저장소 시크릿으로 등록합니다.
2. **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 고릅니다.
3. 저장소 소유자와 이름이 달라지면 `astro.config.mjs`의 `site`와 `base`를 수정합니다.
4. Actions의 **Refresh and deploy**를 실행하거나 예약 실행을 기다립니다. 수집과 정적 사이트 배포는 같은 워크플로에서 이뤄집니다. 사이트 수정 사항으로 배포가 실행되면 저장소의 스냅샷으로 빌드합니다.

로컬에서 라이브 수집을 할 때는 수집기를 실행하는 셸의 `GENRANK_API_KEY` 환경변수로 키를 전달합니다. 수집기는 `.env.local`을 읽지 않습니다.

## AI 사용과 라이선스

앱은 실시간 AI 기능을 사용하지 않습니다. GenRank가 이미 측정한 AI 답변의 언급과 공동 언급 집계를 사용합니다. 초기 구현은 Codex CLI로 했고, 이후 일부 수정과 회귀 테스트는 Antigravity(Gemini)로 했습니다. 검토와 검증, 일부 수정은 Grok Bot 팀의 개발 담당 봇이 맡았습니다.

제작자: injaej

앱 코드는 [MIT 라이선스](LICENSE)입니다. Do Hyeon과 Gothic A1은 SIL Open Font License 1.1에 따라 배포하며, 사본은 각각 [Do Hyeon OFL](public/fonts/OFL-do-hyeon.txt)과 [Gothic A1 OFL](public/fonts/OFL-gothic-a1.txt)에 있습니다. GenRank 데이터는 이 저장소의 MIT 라이선스 적용 대상에서 제외됩니다.

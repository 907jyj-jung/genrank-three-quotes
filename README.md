![데스크톱 1440px 화면: 이사 조건을 고르고 견적 문의처 세 장을 보는 작업 화면](docs/screenshots/live-1440.png)
![모바일 390px 화면: 이사 조건을 고르고 견적 문의처 세 장을 보는 작업 화면](docs/screenshots/live-390.png)

## 데이터에서 찾은 것

측정 주는 **2026-12-27 주**입니다. `data/snapshot.json`의 `weekStart`에 기록된 값이며, 이 스냅샷은 2026-12-06부터 2026-12-27까지의 최근 4주 기록을 담습니다. 출처: [GenRank.com 이삿짐센터](https://www.genrank.com/ko-kr/c/services-logistics-moving). 언급 건수는 수집된 모든 언급의 합이고, 중개 앱과 이사업체의 구분은 `data/brands.json`의 분류를 따릅니다.

**1. 중개 앱 비중 (2026-12-27 주)**

- 전국 질문 7개: 언급 476건 중 218건(**45.8%**)이 중개 앱입니다. 계산: `src/lib/insights.ts`의 `computeGlobalInsights` → `nationalComposition`.
- 원룸·소형 이사: 언급 61건 중 51건(**83.6%**)이 중개 앱이고, 10건(16.4%)이 실제 이사업체입니다. 계산: `src/lib/insights.ts`의 `buildInsights` → `conditions`.
- 포장이사 가격 우선 질문은 74건 중 47건(63.5%), 꼼꼼함 우선 질문은 81건 중 35건(43.2%)이 중개 앱입니다. 계산: `src/lib/insights.ts`의 `buildInsights` → `conditions`.

**2. 필터 없는 AI 세 곳과 견적 세 장의 대조 (2026-12-27 주)**

원룸·소형 이사에서 필터 없이 뽑은 세 곳은 짐싸, 숨고, 미소.kr이며 모두 중개 앱입니다. 이 앱의 견적 세 장은 짐싸, 국가대표로지스, 로젠 이사로, 중개 앱이 한 곳입니다. 겹침은 **51.7%에서 4.0%로** 줄어듭니다. 첫 화면은 원룸·소형 이사를 기본으로 보여 주며, [원룸·소형 이사 페이지](https://injaej.github.io/genrank-three-quotes/move/logistics-moving-transactional-small-moving/)에서도 같은 대조를 볼 수 있습니다.

겹침: 두 곳이 같은 AI 답변에 함께 나온 비율(덜 나온 곳 기준, 세 짝 평균)

계산: `src/lib/insights.ts`의 `buildInsights`가 조건마다 `computeRawVsSelected`를 호출합니다(`comparisons`). 겹침은 `averageOverlap`이 구합니다.

| 조건 (2026-12-27 주) | 필터 없는 AI 세 곳의 중개 앱 | 견적 세 장의 중개 앱 | 겹침 (AI 세 곳) | 겹침 (견적 세 장) |
| --- | --- | --- | --- | --- |
| 원룸·소형 이사 | 3/3 | 1/3 | 51.7% | 4.0% |
| 포장이사, 가격 우선 | 1/3 | 1/3 | 75.2% | 61.0% |
| 포장이사, 꼼꼼함 우선 | 0/3 | 1/3 | 92.0% | 75.2% |
| 짐 보관이 필요한 이사 | 0/3 | 0/3 | 60.0% | 51.3% |
| 반포장이사 | 1/3 | 1/3 | 75.2% | 61.0% |
| 믿을 만한 곳 우선 | 0/3 | 0/3 | 92.0% | 92.0% |
| 멀리 가는 이사 | 0/3 | 0/3 | 86.6% | 86.6% |

겹침이 항상 줄어드는 것은 아닙니다. 믿을 만한 곳 우선과 멀리 가는 이사에서는 두 결과가 같습니다.

**3. 지역 질문 답변에 다시 나온 전국 브랜드 (2026-12-27 주)**

지역 질문 32개의 언급 778건 중 546건(**70.2%**)은 전국 질문에도 나온 브랜드였습니다. 전국 질문에는 나오지 않은 업체의 언급은 232건(29.8%)입니다. 70.2%는 `src/lib/insights.ts`의 `computeGlobalInsights`가 `regionalNationalEchoPct`로 계산하고, 지역별 건수는 `buildInsights`가 만드는 `regions`와 `computeRegionalEcho`에서 나옵니다.

아산시, 부산광역시, 파주시, 평택시, 인천광역시, 진주시, 울산광역시, 양산시의 8곳은 전국 질문에 나오지 않은 업체의 언급이 0건이었습니다. 이 지역 수는 `computeGlobalInsights`의 `zeroLocalRegionCount`입니다. 앱 화면에는 사용자가 고른 지역의 수치만 표시합니다.

위 수치는 2026-12-27 주 스냅샷의 고정된 기록입니다. 매주 화요일 갱신으로 데이터가 바뀌면 화면의 수치는 새 스냅샷으로 다시 계산됩니다. 이 결과는 수집한 AI 답변의 기록이며 업체의 품질이나 가격을 나타내지 않습니다.

# 이사 견적 세 장

[![Refresh and deploy](https://github.com/injaej/genrank-three-quotes/actions/workflows/refresh.yml/badge.svg)](https://github.com/injaej/genrank-three-quotes/actions/workflows/refresh.yml)

이사 조건을 고르면 최근 4주 AI 답변의 언급 기록에서 견적 문의처 세 곳을 골라 줍니다. 같은 내용으로 견적을 물어보고, 업체마다 들은 금액과 작업 조건을 적어 비교할 수 있습니다. 매주 화요일 10:17 KST에 GitHub Actions가 주간 GenRank 기록을 새로 수집하고 정적 사이트를 다시 빌드해 배포합니다.

출처: [GenRank.com](https://www.genrank.com/ko-kr/c/services-logistics-moving)

GenRank.com은 AI 서비스의 답변을 센 기록이며 업체의 품질을 보증하지 않습니다. 세 곳을 고른 규칙은 이 앱이 만든 것입니다.

## 페이지 예시

- 조건 페이지 (포장이사, 가격 우선): https://injaej.github.io/genrank-three-quotes/move/logistics-moving-transactional-packing-moving/
- 지역 페이지 (부산광역시): https://injaej.github.io/genrank-three-quotes/area/busan/
- 업체 기록 페이지 (Allvan): https://injaej.github.io/genrank-three-quotes/mover/allvan/

## 검색 노출

아래 값은 `npm run build`로 생성한 `dist`의 HTML에서 확인했습니다. 예시별 `src/lib/site-data.ts` 항목이 `title`, `description`, 이미지 경로를 정의합니다. `src/layouts/Layout.astro`가 이 값을 HTML `<head>`에 넣고 `astro.config.mjs`의 사이트 주소와 기본 경로로 `og:image` URL을 만듭니다. `src/pages/og/[kind]/[key].png.ts`가 해당 URL의 1200×630 PNG를 빌드할 때 생성합니다.

### 홈 `/`

- 코드 `src/lib/site-data.ts`의 `homeMeta`
- `title` — 이사 견적 세 장, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장
- `description` — 포장이사, 반포장이사, 원룸 이사 조건을 고르면 견적을 물어볼 곳 세 곳을 고릅니다. 같은 요청서를 보내고 통화하며 들은 금액을 적어 한 곳을 정하세요.
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/page/home.png`

### 조건 `/move/logistics-moving-transactional-packing-moving/`

- 코드 `src/lib/site-data.ts`의 `movePages`
- `title` — 포장이사, 가격 우선 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장
- `description` — 포장이사, 가격 우선 견적을 물어볼 곳 세 곳을 최근 4주 AI 답변 기록에서 고릅니다. 같은 요청서를 보내고 통화 내용을 적어 두세요. 출처: GenRank.com
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/move/logistics-moving-transactional-packing-moving.png`

### 지역 `/area/busan/`

- 코드 `src/lib/site-data.ts`의 `areaPages`
- `title` — 부산광역시 이사 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장
- `description` — 부산광역시에서 출발하는 이사 견적을 물어볼 곳 세 곳을 고릅니다. 셋째 장은 부산광역시 기록을 먼저 봅니다. 출처: GenRank.com
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/area/busan.png`

### 업체 `/mover/allvan/`

- 코드 `src/lib/site-data.ts`의 `moverPages`
- `title` — Allvan (전국) 이사 견적 문의 전에 볼 기록 | 이사 견적 세 장
- `description` — Allvan (전국)가 어떤 이사 조건과 지역 질문의 AI 답변에 나왔는지 최근 4주 기록으로 봅니다. 이 업체를 넣어 견적 요청서를 쓸 수 있습니다.
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/mover/allvan.png`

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

## 디자인

`src/layouts/Layout.astro`에서 글꼴과 공통 스타일을 불러옵니다. `src/styles/tokens.css`와 `src/styles/global.css`는 제목, 업체명, 검수 도장에 `Do Hyeon` 400을, 본문과 표에는 `Gothic A1` 400과 600을 적용합니다. 표와 본문의 수치는 `font-variant-numeric: tabular-nums`로 자릿수 폭을 맞춥니다.

`src/styles/tokens.css`의 여섯 색은 바탕 `--kraft: #D7B48A`, 용지 `--paper: #F3E3C3`, 글자와 테두리 `--ink: #1F2A36`, 링크와 주요 버튼 `--carbon: #1F4E9A`, 선택 표시 `--tape: #F2C230`, 검수 도장과 오류 글자 `--stamp: #9B2C22`입니다. 원본 대조 패널의 사본 용지는 `src/styles/global.css`에서 `rgba(31, 42, 54, 0.05)` 틴트와 `1.5px dashed var(--ink)` 테두리만 사용합니다.

좌우 여백은 `--gutter: 16px`, 본문 최대 폭은 `--content-width: 1120px`입니다. 견적 용지를 한 장씩 옆으로 밀어 겹쳐 보이게 하는 단차는 `--sheet-step: 8px`입니다. 800px 이상에서는 좌우 여백이 32px, 단차가 16px로 늘어납니다. 주요 안쪽 여백은 8px / 12px / 16px / 24px이며 요소 사이 간격은 8px / 16px / 24px / 32px을 기준으로 잡습니다.

`src/styles/global.css`의 `@media (min-width: 800px)`에서는 조건과 견적 용지를 좌우로 배치하고, `@media (max-width: 430px)`에서는 더 좁은 화면에 맞춰 간격을 줄입니다. 390px 화면에서는 `src/components/Workspace.astro`의 조건 `<details id="condition-details">`가 기본으로 접혀 있습니다. 기본 근거 띠는 두 줄 이내에 머물고 원본 대조와 주간 변화 패널은 닫혀 있어 첫 견적 용지가 첫 화면에 보입니다. 하단에는 `.mobile-request` 요청서 버튼이 고정됩니다. 모든 버튼의 최소 높이는 44px이며 가로 넘침은 0px입니다.

견적 용지의 단차, 사본 테두리, 검수 도장을 코드로 구현했습니다. `tests/design-discipline.test.ts`는 여섯 색 토큰과 함께 그라데이션(`linear-gradient`, `radial-gradient`, `conic-gradient`), 글래스모피즘(`backdrop-filter`), 이모지 아이콘, 균일 카드 격자(`repeat(auto-fit`, `repeat(auto-fill`), 차트·KPI 숫자 상자용 라이브러리의 미사용을 자동으로 검증합니다.

## 선정 규칙

- 첫 장은 고른 질문에서 언급 비중이 높은 곳을 고릅니다. 두 조건이면 두 질문의 언급 수와 답변 수를 합칩니다. 언급 2회 이상 후보가 5곳 미만이면 1회 언급된 후보까지 봅니다.
- 둘째 장은 언급 비중이 높은 후보군 중 첫 장과 같은 답변에 덜 등장한 곳을 고릅니다. 셋째 장은 선택 지역에서 2회 이상 언급된 업체를 우선하고, 후보가 부족하면 겹침이 적은 전국 업체를 고릅니다.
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

## 안정성

- **빈 결과**는 `src/scripts/stability-states.ts`의 `bindEmptyResult`가 렌더된 세 장을 관찰해 표시합니다. `src/lib/stability-states.ts`의 `shouldShowEmptyResult`는 조건을 골랐고 세 장이 모두 비었을 때만 안내를 켭니다. `emptyResultMessage`는 현재 지역과 중개 앱 선택에 맞춰 조건을 바꾸거나 아는 업체를 직접 넣는 방법을 안내합니다. [화면 연결](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/stability-states.ts#L85-L110), [판단과 문구](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/lib/stability-states.ts#L4-L14)
- **느린 응답**은 인라인 스크립트가 첫 스냅샷 요청 전에 fetch 감시를 설치합니다. Astro가 번들링한 안정성 모듈이 시작되면 그동안 관찰한 요청을 넘겨받습니다. `data/snapshot.json` 요청이 2초 이어지면 현재 화면으로 계속 진행할 수 있다고 안내합니다. 앱이 응답 처리를 끝내면 복제본 읽기 상태와 관계없이 안내가 사라지고, 재시도하면 2초를 새로 잽니다. [감시 설치와 모듈 로드](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/layouts/Layout.astro#L76-L92), [요청과 완료 상태 관찰](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/stability-states.ts#L19-L74), [지연 기준](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/lib/stability-states.ts#L1-L2), [지연 안내 표시](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/stability-states.ts#L112-L140)
- **데이터 파일·API 오류**는 `#snapshot-status`와 `#snapshot-retry`가 모두 표시됐을 때 분류합니다. 해당 요청의 신호가 중단되었으면 복제본이 유효한 JSON이어도 시간 초과로 판단합니다. 그 외에는 요청 실패, HTTP 오류, JSON 파싱 실패를 구분합니다. 성공 HTTP 응답의 본문을 `JSON.parse`로 읽을 수 있는데 앱이 오류를 표시하면 스키마 불일치로 판단합니다. 실제 스키마 검증은 앱의 `loadSnapshot`이 수행합니다. [응답 복제본 읽기](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/stability-states.ts#L42-L51), [원인 판단과 문구](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/lib/stability-states.ts#L25-L47), [기존 오류 안내 연결](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/stability-states.ts#L125-L137), [스키마 검증](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/app.ts#L317-L320)
- **PR #5의 로딩·오류·재시도**는 `src/scripts/app.ts`의 `loadSnapshot`이 처리합니다. 첫 요청이 800ms 이어지면 기존 로딩 문구를 표시하고 8초에 요청을 중단합니다. 실패하면 오류 안내와 ‘다시 불러오기’를 표시합니다. 버튼으로 다시 요청해 성공하면 상태 안내가 닫힙니다. [로딩과 중단](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/app.ts#L297-L320), [성공·오류·재시도](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/src/scripts/app.ts#L338-L353)

Vitest의 `tests/stability-states.test.ts`에서 다음 항목을 확인합니다. [빈 결과 테스트](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/tests/stability-states.test.ts#L8-L35), [스냅샷 테스트](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/tests/stability-states.test.ts#L37-L77)

- `조건을 고르지 않으면 안내하지 않는다`, `조건을 골랐고 세 장이 모두 비어 있으면 안내한다`, `업체가 한 장이라도 있으면 안내하지 않는다`, `지역과 중개 앱 선택에 맞는 안내만 넣는다`
- `지연 안내 기준은 2초다`, `네트워크, HTTP 404, 손상된 JSON, 시간 초과를 구분한다`, `복제본이 유효한 JSON이어도 요청이 중단됐으면 시간 초과로 분류한다`, `앱이 파싱할 수 있는 JSON에 오류를 표시하면 스키마 불일치로 분류한다`, `오류 원인별로 한국어 재시도 안내를 제공한다`

`node scripts/smoke-stability-states.mjs [캡처 폴더]`는 1440px, 390px, 320px에서 정상·빈 스냅샷, 첫 요청 지연, 응답 헤더 대기 및 본문 수신 중 8초 시간 초과, HTTP 404, 잘못된 JSON, 스키마 불일치, 네트워크 오류를 확인합니다. 앱이 성공하거나 본문 수신이 중단되면 지연 안내가 사라지는지 확인하고, 오류 후 복구, 브라우저 오류와 가로 넘침도 점검합니다. 자체 preview는 실제로 열린 포트가 요청한 포트(기본 4331, `QUOTE3_STABILITY_PORT`로 변경)와 다르면 검사 전에 종료합니다. 캡처 폴더를 생략하면 운영체제 임시 폴더에 저장합니다. [오류 응답 주입](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/scripts/smoke-stability-states.mjs#L34-L43), [부분 본문 주입](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/scripts/smoke-stability-states.mjs#L140-L171), [preview 포트 확인](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/scripts/smoke-stability-states.mjs#L173-L185), [브라우저 시나리오](https://github.com/injaej/genrank-three-quotes/blob/a3a95b2c5668f419147f391c5c704ac716f3db8f/scripts/smoke-stability-states.mjs#L190-L305)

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

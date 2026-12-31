# 검색 노출

아래 값은 `npm run build`로 생성한 `dist`의 HTML에서 확인했습니다. 예시별 `src/lib/site-data.ts` 항목이 `title`, `description`, 이미지 경로를 정의합니다. [`src/layouts/Layout.astro`](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/layouts/Layout.astro#L26-L44)가 이 값을 HTML `<head>`에 넣고 [`astro.config.mjs`](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/astro.config.mjs#L4-L10)의 사이트 주소와 기본 경로로 `og:image` URL을 만듭니다. [`src/pages/og/[kind]/[key].png.ts`](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/pages/og/%5Bkind%5D/%5Bkey%5D.png.ts#L19-L24)가 이미지 경로를 만들고, 빌드 시 [1200×630 크기](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/pages/og/%5Bkind%5D/%5Bkey%5D.png.ts#L8-L11)로 [PNG를 생성합니다](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/pages/og/%5Bkind%5D/%5Bkey%5D.png.ts#L69-L76).

### 홈 `/`

- 코드 [homeMeta](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/site-data.ts#L16-L20)
- `title` — 이사 견적 세 장, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장
- `description` — 포장이사, 반포장이사, 원룸 이사 조건을 고르면 견적을 물어볼 곳 세 곳을 고릅니다. 같은 요청서를 보내고 통화하며 들은 금액을 적어 한 곳을 정하세요.
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/page/home.png`

### 조건 `/move/logistics-moving-transactional-packing-moving/`

- 코드 [movePages](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/site-data.ts#L35-L48)
- `title` — 포장이사, 가격 우선 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장
- `description` — 포장이사, 가격 우선 견적을 물어볼 곳 세 곳을 최근 4주 AI 답변 기록에서 고릅니다. 같은 요청서를 보내고 통화 내용을 적어 두세요. 출처: GenRank.com
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/move/logistics-moving-transactional-packing-moving.png`

### 지역 `/area/busan/`

- 코드 [areaPages](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/site-data.ts#L50-L61)
- `title` — 부산광역시 이사 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장
- `description` — 부산광역시에서 출발하는 이사 견적을 물어볼 곳 세 곳을 고릅니다. 셋째 장은 부산광역시 기록을 먼저 봅니다. 출처: GenRank.com
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/area/busan.png`

### 업체 `/mover/allvan/`

- 코드 [moverPages](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/site-data.ts#L85-L96)
- `title` — Allvan (전국) 이사 견적 문의 전에 볼 기록 | 이사 견적 세 장
- `description` — Allvan (전국)가 어떤 이사 조건과 지역 질문의 AI 답변에 나왔는지 최근 4주 기록으로 봅니다. 이 업체를 넣어 견적 요청서를 쓸 수 있습니다.
- `og:image` — `https://injaej.github.io/genrank-three-quotes/og/mover/allvan.png`

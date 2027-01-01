# 이사 견적 세 장

## 심사 기준별 근거

| 기준 | 근거 | 코드·파일 |
| --- | --- | --- |
| 실행 방법 (명령 3개) | `npm ci`, `npm run collect -- --fixtures`, `npm run dev`를 차례로 실행합니다. | [설치](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/.github/workflows/refresh.yml#L43-L47) · [npm 스크립트](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/package.json#L10-L16) · [픽스처 옵션](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/collect.ts#L241-L248) |
| GenRank API 경로 | 공통 접두사 `/api/v2` 아래 정기 수집은 `/runs`, `/categories/services-logistics-moving/questions`, `/categories/services-logistics-moving/graph`, `/regions`, `/questions/results`, `/entities/{id}`를 사용하며, 1회 이력 보강은 `/categories/services-logistics-moving/history`, `/questions/{slug}/history`를 사용합니다. | [API 주소](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/genrank.ts#L1-L5) · [카테고리 키](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/build-snapshot.ts#L5-L9) · [주간 수집](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/collect.ts#L155-L184) · [질문 결과](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/collect.ts#L61-L69) · [이력 보강](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/collect-history.ts#L150-L161) |
| 빈 결과 / 느린 응답 / API 오류 | 세 장이 모두 비면 조건 변경·직접 입력을 안내하고, 스냅샷 요청이 2초 이어지면 계속 진행할 수 있다고 알리며, 실패하면 원인별 문구와 ‘다시 불러오기’를 표시합니다. 빈 결과 확인: 로컬에서 `npm run build` 후 `node -e "const f='dist/data/snapshot.json',fs=require('fs'),s=JSON.parse(fs.readFileSync(f));for(const x of [...s.conditions,...s.regions])x.mentions={};fs.writeFileSync(f,JSON.stringify(s))"`를 실행하고 `npx astro preview`로 [로컬 홈](http://localhost:4321/genrank-three-quotes/)을 열면 세 장이 비고 안내가 나옵니다(공개 사이트의 현재 데이터에서는 재현되지 않으며, 다시 빌드하면 원래대로 돌아옵니다). | [빈 결과](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/scripts/stability-states.ts#L100-L124) · [지연 안내](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/scripts/stability-states.ts#L127-L143) · [2초 기준](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/stability-states.ts#L1-L2) · [오류와 재시도](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/scripts/app.ts#L380-L402) · [수집 실패 시 기존 데이터 사용](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/.github/workflows/refresh.yml#L77-L83) |
| 페이지별 `title` / `description` / `og:image` | 홈 `/`의 `title`은 이사 견적 세 장, 세 곳에 같은 조건으로 물어보기 \| 이사 견적 세 장, `description`은 포장이사, 반포장이사, 원룸 이사 조건을 고르면 견적을 물어볼 곳 세 곳을 고릅니다. 같은 요청서를 보내고 통화하며 들은 금액을 적어 한 곳을 정하세요. `og:image`는 `https://injaej.github.io/genrank-three-quotes/og/page/home.png`입니다. | [홈 메타](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/site-data.ts#L16-L20) · [HTML 출력](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/layouts/Layout.astro#L26-L44) · [PNG 응답](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/pages/og/%5Bkind%5D/%5Bkey%5D.png.ts#L73-L76) |
| 항목별 출처·원본 링크 | GenRank 기록이 있는 견적 장에 질문·업체 원본 링크를 표시하며, 업체 기록 페이지는 언급 항목 옆의 원본 질문과 인용 페이지 링크를 표시합니다. 상자 옆면(홈에서 지역을 선택한 경우와 지역 페이지)의 출처 줄, 홈과 지역 페이지의 전체 통계 문장 끝, 주간 변화 패널, 방법 페이지의 소개·가져오는 기록·주간 변화 기록에도 '원본' 링크가 있습니다. 한 지역이나 한 조건의 기록은 해당 GenRank 질문 페이지로, 여러 질문을 합친 수치는 이사 카테고리 페이지로 연결됩니다. | [장별 링크 생성](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/render-sheets.ts#L46-L51) · [장별 링크 출력](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/render-sheets.ts#L73-L80) · [항목별 원본·인용 링크](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/pages/mover/%5Bkey%5D.astro#L29-L56) · [상자 옆면 원본](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/render-box-side.ts#L10) · [상자 옆면 출처 줄](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/render-box-side.ts#L24) · [전체 통계 원본](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/BoxSide.astro#L12) · [주간 변화 원본](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/Workspace.astro#L144-L145) · [주간 변화 링크 규칙](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/v2-ui.ts#L117-L121) · [방법 페이지 소개](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/pages/method.astro#L11) · [방법 페이지 가져오는 기록](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/pages/method.astro#L24) · [방법 페이지 주간 변화 기록](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/pages/method.astro#L35-L40) |
| 주간 재수집·저장 | `17 1 * * 2`는 매주 화요일 10:17 KST이며, 새 측정 주를 수집해 검증한 스냅샷을 `data/snapshot.json`에 저장합니다. | [cron](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/.github/workflows/refresh.yml#L3-L5) · [수집 실행](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/.github/workflows/refresh.yml#L61-L64) · [새 주 감지와 재수집](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/collect.ts#L155-L194) · [검증과 저장](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/scripts/collect.ts#L197-L212) |
| 측정 주 표시 | 상단과 견적 장에 스냅샷의 측정 주를 표시합니다. 근거 스냅샷은 **2026-12-27 주**입니다. | [상단 표시](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/layouts/Layout.astro#L54-L60) · [장별 표시](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/render-sheets.ts#L77-L80) · [스냅샷 측정 주](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/data/snapshot.json#L2-L5) |
| 독창성: 우리 동네 상자 옆면 | 출발 지역을 고르면 그 지역 질문에서 AI가 부른 이름을 이사 상자 옆면처럼 보여 줍니다. 전국 질문에도 나온 이름은 가장자리에 작고 흐린 글씨로, 그 지역 질문에서만 나온 이사업체 이름은 가운데 큰 글씨로 가나다순으로 적고, 번호·목록·막대는 쓰지 않습니다. 지역을 고르지 않으면 상자를 표시하지 않으며, 지역 페이지는 그 지역 상자를 정적 HTML로 담습니다. 2026-12-27 주 스냅샷의 전체 통계는 “32개 지역 전체로 보면, 지역에서만 나온 이사업체 22곳 중 16곳(72.7%)은 이름에 '익스프레스'가 들어간다”입니다. 이 문장은 빌드 때 계산해 홈과 지역 페이지의 상자 옆에 보이는 정적 HTML로 표시합니다. 순천시는 가운데 이름 2곳(가고파익스프레스, 남도익스프레스), 언급 20/32건입니다. 상자는 기존 이미지 저장 코드를 다시 써서 1080×1350 PNG로 저장하며, 추가 API 호출은 없습니다. | [지역별 계산](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/box-side.ts#L14-L54) · [전체 수치 계산](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/box-side.ts#L56-L82) · [홈·지역 정적 문구](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/BoxSide.astro#L11-L12) · [PNG 저장](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/scripts/box-side-image.ts#L57-L124) · [테스트](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/tests/box-side.test.ts#L10-L44) |
| 조건과 지역에 따라 달라지는 세 장 | 고른 이사 조건과 출발 지역으로 업체를 고릅니다. 첫 장은 언급 비중이 높은 곳, 둘째 장은 같은 AI 답변에 함께 나온 비율이 낮은 곳, 셋째 장은 출발 지역의 업체를 우선 고릅니다. 업체를 바꾸거나 직접 넣을 수도 있습니다. | [겹침을 줄여 고르는 규칙](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/select.ts#L106-L146) · [업체 바꾸기와 직접 넣기](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/select.ts#L153-L189) |
| 데이터에서 찾은 사실과 근거 | 지역 질문에만 나온 이사업체 중 이름에 '익스프레스'가 들어간 비율을 전체 지역 수, 업체 수와 함께 보여 줍니다. 조건별 중개 앱 비중도 언급 건수와 함께 표시합니다. ‘AI 원본 뜯어보기’를 열면 필터 없는 AI 세 곳과 이 서비스가 고른 세 곳의 겹침, 근거 문장 전체, 측정 주와 GenRank 원본 질문 링크를 볼 수 있습니다. | [전체 통계](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/box-side.ts#L56-L82) · [중개 앱 비중](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/v2-ui.ts#L16-L34) · [겹침 비교](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/v2-ui.ts#L40-L67) · [원본 대조 패널](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/Workspace.astro#L125-L142) |
| 데이터에서 찾은 새 사실: 지역 간 이사업체 겹침 | 2026-12-27 주 스냅샷에서 이사업체가 나온 32개 지역을 두 곳씩 비교한 496쌍 중 201쌍(40.5%)은 공통 이사업체 브랜드가 0곳이었고, 그 201쌍 중 178쌍에는 공통 중개 앱 브랜드가 있었습니다. 전국 질문 7개에 나온 이사업체 브랜드 12곳 중 3곳(로젠 이사, 영구크린, 통인)은 7개 조건 모두에 나왔으며, 이 3곳의 언급은 전국 질문 7개의 이사업체 언급 258건 중 189건(73.3%)입니다. 화면용 문장은 `src/data/new-facts.json`의 `headline`(“AI 지역 질문 496쌍 중 201쌍은 공통 이사업체 0곳”)이며 화면 삽입은 별도 작업입니다. 지역별 상위 8개·조건별 상위 20개 후보까지만 저장된 범위의 관찰값입니다. 또한 실측 측정 주는 2026-12-27 하나뿐이고 `data/weekly-diff.json`은 `status: "empty"`, `previousWeek: null`, `emptyReason: "no-previous-snapshot"` 상태라 ‘이번 주 바뀐 곳’의 전주 대비 지역별 변화는 아직 실측으로 계산되지 않습니다. | [계산 스크립트](scripts/new-facts.ts) · [결과 데이터](src/data/new-facts.json) · [테스트](tests/new-facts.test.ts) · [탐색 기록](docs/new-facts-analysis.md) · 입력 데이터 [data/snapshot.json](data/snapshot.json) · 재현: `npm run facts:new`, `npm run check:new-facts` |
| 바로 쓰기와 다시 찾아오기 | 첫 화면에서 기본 조건인 원룸·소형 이사의 세 장을 바로 보여 줍니다. 입력은 브라우저에 저장되어 다시 열면 이어지고, 새 측정 주가 나오면 저장했을 때와 달라진 점을 상단에서 알립니다. 이사 2주 전에 주간 변화를 다시 확인하는 일정도 캘린더 파일에 넣을 수 있습니다. | [기본 조건](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/site-data.ts#L12) · [브라우저 저장](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/storage.ts#L4-L8) · [재방문 안내](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/Workspace.astro#L62-L70) · [주간 재방문 비교](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/scripts/v2-panels.ts#L119-L133) · [이사 2주 전 일정](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/Workspace.astro#L226-L227) |
| 디자인: 종이 견적서와 이사 상자 | 크라프트, 종이, 먹색을 중심으로 여섯 색과 Do Hyeon·Gothic A1 글꼴을 씁니다. 세 견적 장은 종이 서류를 옆으로 밀어 놓은 것처럼 단차를 둡니다. 테스트는 그라데이션, 유리 효과, 균일한 카드 격자, 이모지 아이콘, 차트 라이브러리를 쓰지 않는지 검사합니다. | [색과 글꼴](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/styles/tokens.css#L1-L14) · [견적 장 단차](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/styles/global.css#L182-L186) · [디자인 검사](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/tests/design-discipline.test.ts#L23-L55) |
| 디자인: 모바일 배치 | 휴대폰에서는 처음 열 때 조건을 접어 두고, 통화 비교를 휴대폰용으로 보여 줍니다. 화면 아래에는 요청서 쓰기 버튼을 고정하고, 버튼은 최소 높이 44px로 만듭니다. 말줄임된 근거 문장의 전체 내용은 ‘AI 원본 뜯어보기’에서 볼 수 있습니다. | [모바일 비교](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/styles/global.css#L307-L328) · [좁은 화면](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/styles/global.css#L378-L399) · [반응형 전환](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/styles/global.css#L346-L377) · [처음 열 때 조건 접기](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/Workspace.astro#L74) · [화면 너비에 따른 조건 접기](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/scripts/app.ts#L175-L183) · [버튼 최소 높이](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/styles/global.css#L106-L110) · [전체 근거 문장](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/Workspace.astro#L134-L139) |
| 공통 출처와 측정 주 | 모든 페이지 상단에 GenRank.com 이사 카테고리 링크와 측정 주를 표시합니다. 업체 기록 페이지는 언급 항목마다 측정 주를, 상자 옆면과 주간 변화 기록은 각 영역에 측정 주를 표시합니다. 홈과 지역 페이지의 근거 수치 줄에도 같은 측정 주가 표시되며, 전체 통계 문장의 측정 주는 모든 페이지 상단에서 확인할 수 있습니다. | [모든 페이지 상단](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/layouts/Layout.astro#L54-L60) · [근거 수치 줄 측정 주](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/components/Workspace.astro#L122) · [업체 기록](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/pages/mover/%5Bkey%5D.astro#L15) · [업체별 언급](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/pages/mover/%5Bkey%5D.astro#L33-L47) · [상자 옆면](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/render-box-side.ts#L21-L24) · [주간 변화](https://github.com/injaej/genrank-three-quotes/blob/a97ae9c2a20e484584f122cf54e7a2ffa4e7937a/src/lib/v2-ui.ts#L80-L102) |
| 모바일 390px·접근성·성능 측정 | 기준 커밋 `addbeaf`, 측정 날짜 `2027-01-02`(KST), 대상 로컬 미리보기 `http://127.0.0.1:4321/genrank-three-quotes/`(배포본과 `/`, `/area/suncheon/`, `/method/` HTML 바이트·SHA-256 일치 기록). 390×844 캡처 가로 넘침 `0px`. axe-core(390px): `/` `0규칙/0노드`, `/area/suncheon/` `1규칙/1노드`(`heading-order`, moderate, `#sheet-name-0`), `/method/` `0규칙/0노드`. 주요 대비 `7.48:1` / `11.5:1` / `6.34:1`. 키보드 Tab 포커스 `3px solid #1F2A36`(단, `#region` 하단 막대 겹침 및 `#mobile-request a` 순방향 Tab 미도달 확인). Lighthouse 모바일 3회 중앙값 성능 **97**(96–97), 접근성 **100**, 권장사항 **100**, SEO **100**; 홈 첫 로드 **23요청 · 전송 902,135 B(본문 894,515 B)**. | [390px 캡처](docs/screenshots/readme-mobile-390.png) · [모바일·접근성 JSON](docs/readme-mobile-measurement.json) · [Lighthouse JSON](docs/readme-lighthouse-mobile.json) · [배포본 HTML 대조 JSON](docs/readme-deployed-html-check.json) · [모바일 측정 스크립트](scripts/measure-readme-mobile.mjs) · [Lighthouse 스크립트](scripts/measure-readme-lighthouse.mjs) · [배포본 HTML 대조 스크립트](scripts/measure-readme-deployed-html.mjs) |

### 모바일 390px 화면·접근성·성능 측정 (2027-01-02, `addbeaf`)

![모바일 390px 첫 화면: 원룸·소형 이사 기본 조건과 상자 옆면 진입, 첫 견적 장, 하단 고정 요청서 버튼](docs/screenshots/readme-mobile-390.png)

- **측정 대상·환경**: 로컬 정적 미리보기 `http://127.0.0.1:4321/genrank-three-quotes/` (`npm run build` 후 `npx astro preview --host 127.0.0.1 --port 4321`, 기준 커밋 `addbeaf`, 2027-01-02 KST). 배포본 `https://injaej.github.io/genrank-three-quotes/`의 `/`(44,473 B), `/area/suncheon/`(43,103 B), `/method/`(11,257 B) HTML이 `addbeaf`와 화면 코드가 동일한 로컬 빌드(`dist/`)와 바이트·SHA-256 단위로 일치함을 2027-01-02T05:03:44+09:00에 확인해 [docs/readme-deployed-html-check.json](docs/readme-deployed-html-check.json)에 기록했습니다. Chrome `159.0.8154.113`, `axe-core` `4.14.1`, Lighthouse `13.9.1`(버전 고정). 기존 [docs/screenshots/live-390.png](docs/screenshots/live-390.png)는 기본 조건과 상자 옆면 진입이 반영되기 전 구버전 화면이어서 현재 `addbeaf` 화면인 [docs/screenshots/readme-mobile-390.png](docs/screenshots/readme-mobile-390.png)(`390×844px`)를 새로 기록했습니다.
- **접근성 (390×844)**:
  - **가로 넘침**: `/`, `/area/suncheon/`, `/method/` 모두 `0px`.
  - **axe-core**: 홈 `/` 위반 `0규칙 / 0노드`(미확정 `color-contrast` 1노드: `#request-date`), `/area/suncheon/` 위반 `1규칙 / 1노드`(`heading-order`, moderate, `#sheet-name-0`; 미확정 `color-contrast` 5노드: `.box-side-edge` 4개·`#request-date`), `/method/` 위반 `0규칙 / 0노드`.
  - **명도 대비**: 워드마크·`h1`(`#1F2A36` / `#D7B48A`) **7.48:1**, 견적 장 제목 `#sheet-name-1`(`#1F2A36` / `#F3E3C3`) **11.5:1**, 견적 장 링크 `[data-card="1"] .sheet-sources a`(`#1F4E9A` / `#F3E3C3`) **6.34:1**, 하단 `요청서 쓰기` 버튼 `#mobile-request a`(`#F3E3C3` / `#1F4E9A`) **6.34:1**.
  - **키보드 Tab·포커스**: `.skip-link`(Tab 1), `#condition-summary`(Tab 4, Enter로 열기), `input[name="condition"]`(Tab 5), `#region`(Tab 12), `#raw-compare-toggle`(Tab 17), `[data-card="1"] [data-action="replace"]`(Tab 32), `#request-date`(Tab 45) 모두 `:focus-visible` 외곽선 `3px solid rgb(31, 42, 54)`를 표시했습니다. 단, `#region` 포커스 시 하단 고정 `요청서 쓰기` 막대가 요소 중앙을 가렸고(`centerUncovered: false`), `#mobile-request a`는 요청서 구간 진입 시 숨겨지는 동작과 DOM 끝 배치로 순방향 Tab 순회 중 도달하지 않았습니다(`tab: null`).
- **성능 (모바일)**:
  - **Lighthouse 모바일 3회**: 성능 **97 / 96 / 97**(중앙값 **97**), 접근성 **100 / 100 / 100**, 권장사항 **100 / 100 / 100**, SEO **100 / 100 / 100**. 중앙값 기준 FCP `1.7 s`, LCP `1.7 s`, TBT `90 ms`, CLS `0.086`, Speed Index `1.7 s`.
  - **홈 첫 로드 전송량(캐시 비활성화)**: 총 **23요청**, 본문 **894,515 B**, 전송 **902,135 B**(HTML 1건 9,726 B · CSS 1건 180,148 B · JS 5건 99,938 B · 글꼴 13건 566,056 B · 이미지 1건 763 B · JSON 2건 45,504 B).
- **측정 명령과 원자료**: [docs/readme-mobile-measurement.json](docs/readme-mobile-measurement.json) · [docs/readme-lighthouse-mobile.json](docs/readme-lighthouse-mobile.json) · [docs/readme-deployed-html-check.json](docs/readme-deployed-html-check.json) (두 브라우저 측정 스크립트는 `CHROME_PATH` 환경 변수를 우선 사용합니다.)

```sh
npm run build
node scripts/measure-readme-deployed-html.mjs
npx astro preview --host 127.0.0.1 --port 4321
node scripts/measure-readme-mobile.mjs
node scripts/measure-readme-lighthouse.mjs
```

## 무엇인가

이사 조건을 고르면 최근 4주 AI 답변의 언급 기록으로 견적 문의처 세 곳을 고릅니다. 같은 내용으로 견적을 물어보고 업체별 금액과 작업 조건을 적어 비교할 수 있습니다.

[서비스 열기](https://injaej.github.io/genrank-three-quotes/) · [GenRank 이삿짐센터 기록](https://www.genrank.com/ko-kr/c/services-logistics-moving)

GenRank.com은 AI 서비스의 답변을 센 기록이며 업체의 품질을 보증하지 않습니다. 세 곳을 고른 규칙은 이 앱이 만든 것입니다.

## 실행 방법

Node.js 22 이상이 필요합니다. Windows에서는 아래 명령의 `npm`을 `npm.cmd`로 실행합니다.

```sh
npm ci
npm run collect -- --fixtures
npm run dev
```

개발 서버가 표시한 Local 주소(기본값 `http://localhost:4321/genrank-three-quotes/`)에서 작업 화면을 엽니다. `--fixtures`를 주거나 `GENRANK_API_KEY`가 없으면 순위와 점수 필드를 뺀 최소 [픽스처](fixtures/README.md)를 사용합니다. 빌드는 `data/snapshot.json`을 입력으로 사용하며 네트워크에서 데이터를 수집하지 않습니다.

테스트는 `npm test`, 정적 사이트 빌드는 `npm run build`로 실행합니다. 빌드 결과는 `dist/`에 만들어집니다.

## API 경로

기준 주소는 `https://www.genrank.com/api/v2`이고 모든 요청에 `language=ko`가 붙습니다. 브라우저는 배포된 스냅샷을 읽고, GenRank API는 수집기가 호출합니다.

| 용도 | 경로 |
| --- | --- |
| 정기 수집 | `/runs`, `/categories/services-logistics-moving/questions`, `/categories/services-logistics-moving/graph`, `/regions`, `/questions/results`, `/entities/{id}` |
| 2027-01-05 1회 이력 보강 | `/categories/services-logistics-moving/history`, `/questions/{slug}/history` |

[데이터 갱신, 빌드, 호출 예산](docs/data-refresh.md) · [![Refresh and deploy](https://github.com/injaej/genrank-three-quotes/actions/workflows/refresh.yml/badge.svg)](https://github.com/injaej/genrank-three-quotes/actions/workflows/refresh.yml)

![데스크톱 1440px 화면: 이사 조건을 고르고 견적 문의처 세 장을 보는 작업 화면](docs/screenshots/live-1440.png)

## 페이지 예시

- 조건 페이지 (포장이사, 가격 우선): https://injaej.github.io/genrank-three-quotes/move/logistics-moving-transactional-packing-moving/
- 지역 페이지 (부산광역시): https://injaej.github.io/genrank-three-quotes/area/busan/
- 업체 기록 페이지 (Allvan): https://injaej.github.io/genrank-three-quotes/mover/allvan/

## 사용 흐름

1. 이사 조건을 최대 두 개 고릅니다. 출발 지역을 고르면 셋째 장에 지역 기록을 우선 사용합니다. 중개 앱을 뺄 수도 있습니다.
2. 각 장에서 측정 주와 GenRank 원본을 확인합니다. 업체를 바꾸거나 아는 업체를 직접 넣고, 필요한 전화번호를 적어 둡니다.
3. 견적 요청서의 날짜, 출발 동네, 도착 동네, 집 크기를 입력합니다. 자동으로 만든 문장을 수정하고 복사할 수 있습니다. 브라우저가 공유를 지원하면 메시지로 보낼 수 있습니다.
4. 통화 비교표에 기본 금액과 추가 금액을 적습니다. 추가 금액이 없으면 ‘없음’을 표시해야 합계를 계산합니다. 업체를 바꾸면 그 장의 전화번호와 통화 기록을 지웁니다.
5. 한 업체로 정한 뒤 이사 날짜와 방문 견적 날짜를 캘린더 파일로 받거나 비교 결과를 이미지로 저장합니다.

입력은 브라우저의 로컬 저장소에 남습니다. 저장을 사용할 수 없는 브라우저에서도 진행 중인 작업은 계속할 수 있습니다.

## 선정 규칙

- 첫 장은 고른 질문에서 언급 비중이 높은 곳을 고릅니다. 두 조건이면 두 질문의 언급 수와 답변 수를 합칩니다. 언급 2회 이상 후보가 5곳 미만이면 1회 언급된 후보까지 봅니다.
- 둘째 장은 언급 비중이 높은 후보군 중 첫 장과 같은 답변에 덜 등장한 곳을 고릅니다. 셋째 장은 선택 지역에서 2회 이상 언급된 업체를 우선하고, 후보가 부족하면 겹침이 적은 전국 업체를 고릅니다.
- 한 브랜드군은 한 장만 넣고 중개 앱은 최대 한 곳까지 넣습니다. 업체 유형과 브랜드군은 제작자가 업체 소개와 공식 사이트를 확인해 `data/brands.json`에 분류했습니다. 제외(exclude) 항목에는 `note`에 사유를 적습니다.
- `data/brands.json`의 업체 ID, 브랜드군 별칭, 이름 규칙, 상위 업체 어디에도 해당하지 않는 업체는 `unreviewed`로 보고 세 장 후보에서 뺍니다. 검토하지 않은 업체 목록은 Actions 실행 요약(Summary)에 남습니다.
- 서울은 별도 지역 측정이 없습니다. 측정이 없는 출발 지역에서는 전국 기록을 씁니다. 지역 기록과 인용은 가능성을 확인하는 자료이며 가격과 제공 서비스는 업체에 직접 문의해야 합니다.

## 상세 문서

- [데이터에서 찾은 것](docs/insights.md)
- [검색 노출과 페이지별 메타](docs/search-metadata.md)
- [디자인과 화면 캡처](docs/design.md)
- [안정성과 로컬 검증](docs/reliability.md)
- [V2 화면 미리보기](docs/v2-preview.md)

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

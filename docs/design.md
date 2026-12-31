# 디자인

`src/layouts/Layout.astro`에서 글꼴과 공통 스타일을 불러옵니다. `src/styles/tokens.css`와 `src/styles/global.css`는 제목, 업체명, 검수 도장에 `Do Hyeon` 400을, 본문과 표에는 `Gothic A1` 400과 600을 적용합니다. 표와 본문의 수치는 `font-variant-numeric: tabular-nums`로 자릿수 폭을 맞춥니다.

`src/styles/tokens.css`의 여섯 색은 바탕 `--kraft: #D7B48A`, 용지 `--paper: #F3E3C3`, 글자와 테두리 `--ink: #1F2A36`, 링크와 주요 버튼 `--carbon: #1F4E9A`, 선택 표시 `--tape: #F2C230`, 검수 도장과 오류 글자 `--stamp: #9B2C22`입니다. 원본 대조 패널의 사본 용지는 `src/styles/global.css`에서 `rgba(31, 42, 54, 0.05)` 틴트와 `1.5px dashed var(--ink)` 테두리만 사용합니다.

좌우 여백은 `--gutter: 16px`, 본문 최대 폭은 `--content-width: 1120px`입니다. 견적 용지를 한 장씩 옆으로 밀어 겹쳐 보이게 하는 단차는 `--sheet-step: 8px`입니다. 800px 이상에서는 좌우 여백이 32px, 단차가 16px로 늘어납니다. 주요 안쪽 여백은 8px / 12px / 16px / 24px이며 요소 사이 간격은 8px / 16px / 24px / 32px을 기준으로 잡습니다.

`src/styles/global.css`의 `@media (min-width: 800px)`에서는 조건과 견적 용지를 좌우로 배치하고, `@media (max-width: 430px)`에서는 더 좁은 화면에 맞춰 간격을 줄입니다. 390px 화면에서는 `src/components/Workspace.astro`의 조건 `<details id="condition-details">`가 기본으로 접혀 있습니다. 기본 근거 띠는 두 줄 이내에 머물고 원본 대조와 주간 변화 패널은 닫혀 있어 첫 견적 용지가 첫 화면에 보입니다. 하단에는 `.mobile-request` 요청서 버튼이 고정됩니다. 모든 버튼의 최소 높이는 44px이며 가로 넘침은 0px입니다.

견적 용지의 단차, 사본 테두리, 검수 도장을 코드로 구현했습니다. `tests/design-discipline.test.ts`는 여섯 색 토큰과 함께 그라데이션(`linear-gradient`, `radial-gradient`, `conic-gradient`), 글래스모피즘(`backdrop-filter`), 이모지 아이콘, 균일 카드 격자(`repeat(auto-fit`, `repeat(auto-fill`), 차트·KPI 숫자 상자용 라이브러리의 미사용을 자동으로 검증합니다.

## 화면 캡처

![모바일 390px 화면: 이사 조건을 고르고 견적 문의처 세 장을 보는 작업 화면](screenshots/live-390.png)

[화면별 캡처와 브라우저 검사 기록](design/README.md)

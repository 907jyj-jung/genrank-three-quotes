# 견적 세 장

이사 조건을 고르면 최근 4주 AI 답변 기록에서 서로 덜 겹치는 견적 문의처를 세 곳 고릅니다. 현재 홈은 기본 조건의 세 곳과 언급 근거를 정적으로 표시합니다.

출처: [GenRank.com](https://www.genrank.com/ko-kr/c/services-logistics-moving)

GenRank.com은 AI 서비스의 답변을 센 기록이며 업체의 품질을 보증하지 않습니다. 세 곳을 고른 규칙과 업체 분류는 이 앱의 판단입니다.

## 로컬 실행

Node 22 이상이 필요합니다. Windows PowerShell에서는 `npm.cmd`를 사용합니다.

```powershell
npm.cmd ci
npm.cmd run collect -- --fixtures
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run check:secrets
```

## 주간 수집

| 경로 | 데이터 | 계획 비용 |
| --- | --- | ---: |
| `/runs` | 완료 측정 주 | 1 |
| `/categories/services-logistics-moving/questions` | 활성 질문 | 1 |
| `/categories/services-logistics-moving/graph` | 공동 언급 | 1 |
| `/regions` | 공개 측정 지역 | 1 |
| `/questions/results` | 전국 8개와 지역 32개 결과 | 40 |
| `/entities/{id}` | 업체 상세 | 목표 4, 최대 6 |

기본 계획은 목표 48건, 상세 6곳까지 갱신하면 최대 50건입니다. 재시도를 포함한 상한은 주 60건으로, 월 4.3주 기준 258건과 5주 기준 300건입니다. 방법론 버전과 후보는 질문 결과의 `methodology_version`과 `entities`에서 얻어 별도 방법론·순위 호출을 줄였습니다.

첫 장은 조건 언급 비중이 높은 곳을 선택합니다. 둘째는 첫 장과 덜 겹치는 곳을 고르고, 셋째는 출발 지역의 기록을 우선합니다. 세 장에는 같은 브랜드군을 한 번만, 중개 플랫폼을 최대 한 번 넣습니다.

이 앱은 AI 답변에서 집계된 언급과 공동 언급을 사용합니다. 개발에는 Codex를 사용했습니다.

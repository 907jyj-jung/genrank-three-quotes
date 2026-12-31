# 주간 데이터와 빌드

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

- 정기 수집은 주 1회이며 위 표의 경로를 사용합니다. 별도의 1회 이력 보강 경로는 아래 데이터 갱신 절에 있습니다. 업체 상세 `/entities/{id}`는 회당 4~6곳입니다. 상세가 없는 상위 업체를 최대 4곳 받고, 받은 지 4주가 지난 상세를 합쳐 최대 6곳까지 갱신합니다.
- `/methodology`와 `/categories/{key}/rankings`는 호출하지 않습니다. 방법론 버전과 업체 목록은 `/questions/results` 응답의 `methodology_version`과 `entities`에서 얻고, 앱은 순위를 쓰지 않습니다.
- API 한도는 분당 10건, 하루 100건, 한 달 1,000건입니다. 앱은 분당 8건, 하루 60건, 한 달 400건 이내로 계획합니다.
- 기본 주간 계획은 `1 + 1 + 1 + 1 + 8 + 32 + 4~6 = 48~50`건입니다. 재시도를 포함한 주간 실행 상한 60건은 하루 계획 60건 이하입니다. 4.3주 기준 `60 × 4.3 = 258`건, 5주 기준 `60 × 5 = 300`건이므로 두 경우 모두 월 계획 400건 이하입니다.
- 모든 API 요청은 `language=ko`를 사용합니다. 견적 문의처 선정에는 `status: active`인 질문만 포함합니다.
- 결과 요청을 묶어도 `/questions/results`는 질문 수만큼 차감되고, `304 Not Modified` 응답도 차감됩니다. 호출 사이에는 최소 7.5초를 둡니다.
- 주간 상한 60건은 실행 한 번이 아니라 **한국 시간 기준 ISO 주 전체의 누적**입니다. 사용량은 `data/usage.json`에 ISO 주별로 기록하며, 로컬 동시 실행은 `.usage.lock` 잠금 파일로 막고 워크플로는 하나의 concurrency 그룹(`cancel-in-progress: false`)으로 직렬화합니다.
- 예약 실행과 수동(`force`) 실행 모두 첫 호출 전에 남은 예산을 확인합니다. 남은 양이 최대 계획 50건보다 적으면 한 번도 호출하지 않고 종료 코드 `42`로 끝나며, 워크플로는 수집만 건너뛰고 기존 스냅샷으로 빌드·배포를 계속합니다.
- `data/usage.json`이 없거나 손상되었거나, 기록 시각(`updatedAt`)과 ISO 주가 어긋나거나, 미래 주가 기록되어 있거나, 잠금이 잡혀 있으면 한 번도 호출하지 않고 종료 코드 `43`으로 실패합니다.
- 워크플로 수집(`--push-reservation`)은 첫 API 호출 전에 그 주에 남은 호출 예산을 예약하고 `data/usage.json`만 커밋해 `origin main`에 먼저 push합니다. 이 예약 push가 실패하면 API를 호출하지 않고 종료 코드 `43`으로 워크플로를 중단하며, 강제 push나 `pull --rebase`로 다른 실행의 장부를 덮어쓰지 않습니다. 수집이 끝나면 성공·실패와 관계없이 실제 사용량으로 장부를 갱신하고, 실패 시 기존 스냅샷을 복원합니다.
- 한 주의 누적이 60건을 넘지 않으므로 하루 사용량도 60건 이하입니다. 월요일부터 일요일(KST)이 한 주입니다.
- 이전 스냅샷이 이미 현재 측정 주이면 `/runs` 1건만 쓰고 끝나며, 픽스처 스냅샷이면 라이브 수집을 진행합니다.

## 데이터 갱신

- **새 주 감지:** 완료된 전국 측정 중 가장 최근 주의 `week_start`를 현재 스냅샷과 비교합니다. 더 이전 주이면 기존 스냅샷을 유지합니다. 기존 라이브 스냅샷과 같은 주는 `force` 실행에서만 다시 수집합니다. [기존 스냅샷 유지 조건](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L72-L75), [측정 주 비교](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L155-L161)
- **수집:** 질문 목록, 공동 언급, 지역 목록, 전국·지역 질문 결과와 업체 상세 정보를 받아 스키마로 검증합니다. [응답 검증](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L50-L70), [데이터 수집](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L162-L194)
- **응답 저장:** API 응답을 스냅샷으로 변환하고 검증한 뒤, 비밀 값이 없는지 확인하여 `data/snapshot.json`에 저장합니다. 원본 응답 전체를 따로 저장하지는 않습니다. [스냅샷 생성](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/build-snapshot.ts#L158-L311), [스냅샷 검증](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L197-L200), [스냅샷 저장](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L206-L212), [임시 파일을 이용한 파일 교체](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/history.ts#L9-L19). 워크플로가 저장한 데이터를 저장소에 커밋하고 push합니다. [`scripts/git-usage.ts`](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/git-usage.ts#L119-L183)
- **8주 보존:** 새 주의 라이브 스냅샷을 쓰기 전에 이전 라이브 스냅샷을 `data/history/YYYY-MM-DD.json`에 보관합니다. 저장 후 이력 파일 중 최근 8개만 남깁니다. [`scripts/history.ts`](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/history.ts#L34-L48), [수집 과정의 이전 스냅샷 보관](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L206-L210), [저장 후 이력 정리](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect.ts#L211-L212)
- **weekly-diff 생성:** 현재 스냅샷과 가장 최근의 이전 스냅샷을 비교해 `data/weekly-diff.json`을 만듭니다. 이전 스냅샷이 없으면 `status: "empty"`로 기록합니다. [이전 스냅샷 읽기](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/history.ts#L50-L56), [`scripts/build-weekly-diff.ts`](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/build-weekly-diff.ts#L12-L40), [빈 상태와 비교 계산](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/insights.ts#L256-L307). 빌드 시 이 파일을 `public/data/weekly-diff.json`으로 복사합니다. [`scripts/copy-snapshot.mjs`](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/copy-snapshot.mjs#L8-L17)
- **2027-01-05 보강:** KST 기준 2027-01-05에만 `/categories/services-logistics-moving/history` 1회와 `/questions/{slug}/history` 7회를 호출하여 `data/weekly-history.json`을 저장합니다. 호출 전에 `data/history-backfill-attempt.json`을 기록하며, 완료 또는 시도 기록이 있으면 다시 실행하지 않습니다. 호출 간격 대기 후에도 요청 직전에 날짜를 다시 확인합니다. [시작 날짜와 중복 실행 확인](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect-history.ts#L114-L120), [호출 전 시도 기록](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect-history.ts#L139-L147), [이력 수집과 저장](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect-history.ts#L150-L163), [전송 전 날짜 확인](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/collect-history.ts#L32-L44), [대기 후 전송](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/genrank.ts#L69-L89)

### 워크플로 단계

[예약 실행](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L4-L5)은 매주 화요일 10:17 KST에 시작하며, [수동 실행](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L6-L11)도 가능합니다. [main push](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L12-L22)로 시작한 실행은 수집 단계를 건너뜁니다.

| 순서 | `.github/workflows/refresh.yml` 단계 | 내용 |
| --- | --- | --- |
| 1 | [Collect weekly snapshot](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L49-L83) | 주간 스냅샷 수집, 이전 스냅샷 보관, 이력 정리 |
| 2 | [Backfill weekly history](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L84-L91) | 2027-01-05 이력 보강 |
| 3 | [Build weekly diff](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L92-L104) | `data/weekly-diff.json` 생성 |
| 4 | [Commit snapshot and usage](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L105-L111) | 데이터와 사용량을 커밋하고 push |
| 5 | [빌드와 아티팩트 업로드](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L112-L117) | 정적 사이트 빌드, 비밀 값 검사, Pages 아티팩트 업로드 |
| 6 | [Deploy to GitHub Pages](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L118-L127) | GitHub Pages 배포 |

# 안정성과 검증

## 안정성

- **빈 결과**는 `bindEmptyResult`가 견적 세 장을 관찰해 표시합니다. 조건을 골랐고 세 장이 모두 비면 지역과 중개 앱 선택에 맞춰 조건을 바꾸거나 아는 업체를 직접 넣는 방법을 안내합니다. [화면 연결](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/scripts/stability-states.ts#L100-L124), [판단과 문구](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/stability-states.ts#L4-L14)
- **느린 응답**은 인라인 스크립트가 첫 스냅샷 요청 전에 감시를 설치하고, 안정성 모듈이 시작되면 관찰한 요청을 넘겨받아 처리합니다. 요청이 2초 이어지면 현재 화면으로 계속 진행할 수 있다고 안내합니다. 앱이 응답 처리를 끝내면 지연 안내가 사라지고, 재시도하면 2초를 새로 잽니다. [감시 설치와 모듈 로드](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/layouts/Layout.astro#L76-L98), [요청과 완료 상태 관찰](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/scripts/stability-states.ts#L36-L76), [지연 기준](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/stability-states.ts#L1-L2), [지연 안내 표시](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/scripts/stability-states.ts#L127-L143)
- **데이터 파일·API 오류**는 `loadSnapshot`이 실제 요청과 본문을 처리하는 단계에서 분류합니다. HTTP 상태 오류, 요청·본문 읽기 중 네트워크 오류, 손상된 JSON, 스키마 불일치, 시간 초과, 화면 갱신 오류에 맞춰 문구를 표시합니다. 정기 수집 실패 시에는 워크플로가 기존 스냅샷으로 빌드합니다. [스냅샷 로드와 검증](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/scripts/app.ts#L332-L345), [원인 판단과 문구](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/lib/stability-states.ts#L16-L35), [오류 안내 표시](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/scripts/app.ts#L370-L379), [수집 실패 처리](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/.github/workflows/refresh.yml#L77-L83)
- **PR #5의 로딩·오류·재시도**는 첫 요청이 800ms 이어지면 로딩 문구를 표시하고 8초에 요청을 중단합니다. 실패하면 오류 안내와 ‘다시 불러오기’를 표시합니다. 버튼으로 다시 요청해 성공하면 상태 안내가 닫힙니다. [로딩과 중단](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/scripts/app.ts#L318-L334), [성공·오류·재시도](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/src/scripts/app.ts#L364-L392)

Vitest의 `tests/stability-states.test.ts`에서 다음 항목을 확인합니다. [빈 결과 테스트](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/tests/stability-states.test.ts#L8-L35), [스냅샷 테스트](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/tests/stability-states.test.ts#L37-L80)

- `조건을 고르지 않으면 안내하지 않는다`, `조건을 골랐고 세 장이 모두 비어 있으면 안내한다`, `업체가 한 장이라도 있으면 안내하지 않는다`, `지역과 중개 앱 선택에 맞는 안내만 넣는다`
- 지연 기준 2초, 요청·본문 네트워크 오류와 손상된 JSON의 구분, 본문 읽기 중 시간 초과, 파싱 가능한 JSON의 스키마 불일치, 오류 원인별 한국어 재시도 안내를 확인합니다.

`node scripts/smoke-stability-states.mjs [캡처 폴더]`는 1440px, 390px, 320px에서 정상·빈 스냅샷, 첫 요청 지연, 응답 헤더 대기 및 본문 수신 중 8초 시간 초과, HTTP 404, 잘못된 JSON, 스키마 불일치, 네트워크 오류를 확인합니다. 앱이 성공하거나 본문 수신이 중단되면 지연 안내가 사라지는지 확인하고, 오류 후 복구, 브라우저 오류와 가로 넘침도 점검합니다. 자체 preview는 실제로 열린 포트가 요청한 포트(기본 4331, `QUOTE3_STABILITY_PORT`로 변경)와 다르면 검사 전에 종료합니다. 캡처는 `docs/` 밖에 저장합니다. 캡처 폴더를 생략하면 운영체제 임시 폴더에 저장합니다. [오류 응답 주입](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/smoke-stability-states.mjs#L35-L44), [부분 본문 주입](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/smoke-stability-states.mjs#L141-L171), [preview 포트 확인](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/smoke-stability-states.mjs#L173-L185), [브라우저 시나리오](https://github.com/injaej/genrank-three-quotes/blob/13e09e67adcf90fe13d0566077733f84fa2f786f/scripts/smoke-stability-states.mjs#L190-L305)

## 로컬 검증

[README의 실행 방법](../README.md#실행-방법)으로 설치하고 스냅샷을 준비합니다. 설치된 크로미엄으로 정적 빌드를 점검하려면 아래 명령을 사용합니다. 브라우저 스모크 검사는 별도로 실행하며 캡처는 [화면 캡처 폴더](design/)에 남습니다.

```sh
npm run typecheck
npm test
npm run build
npm run check:secrets
node scripts/smoke.mjs
node scripts/smoke-v2.mjs
```

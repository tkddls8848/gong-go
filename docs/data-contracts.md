# 저장 데이터 계약

작성기와 독자의 위치는 [코드 지도](code-map.md)에 있습니다. 변경 시 각 소비자의 테스트를 확인합니다.

## 현재 데이터 계약

- 인덱스 항목: `{ mode, begin, end, path, count }`
- 서비스 파일: gzip CSV만 사용
- 파일 경로: 일별 `{pre,bid,plan}/YYYY/MM/DD.csv.gz`, 월별 `{pre,bid,plan}/YYYY/MM.csv.gz`
- 배포 데이터: `index.json`과 서비스 CSV만 공개. ECR 분석 결과는 사이트에 올리거나 저장하지 않는다
- 보존: 서비스 CSV와 `raw/` 모두 2020년부터 전부 누적 보관

과거 평문 CSV나 구 인덱스 형식은 런타임에서 변환하지 않습니다.

## 본공고 레코드 키와 제안요청정보 첨부

- 레코드 키: 본공고는 `bidNtceNo`, 사전공고는 `bfSpecRgstNo`, 발주계획은 `orderPlanUntyNo`로 묶습니다. 같은 공고의 정정 차수는 한 행(나중 응답)입니다.
  2026-10-09 전에는 본공고도 `bfSpecRgstNo`를 먼저 써서, 같은 사전규격에서 나온 재공고·분리공고가 한 행으로 덮였습니다(2026-05-13 하루 2,152건 중 29건 유실).
  그 전에 수집한 구간은 다시 수집해야 빠진 공고가 돌아옵니다.
- 제안요청정보 첨부: `eorderAtchFileUrl1~10`, `eorderAtchFileNm1~10`, `eorderDocDivNm1~10`. 공고 목록 API가 아니라
  `getBidPblancListInfoEorderAtchFileInfo`에서 수집기가 받아 붙인 컬럼이라 raw와 서비스 CSV 양쪽에 있습니다.
  공고마다 가장 높은 차수의 목록만, 제안요청서를 앞에 두고 첨부 순번 순으로 싣습니다. 값이 있는 슬롯만 만듭니다.
  읽는 곳은 `public/rows.js`(첨부 목록 뒤에 `source: "제안요청정보"`, `kind`와 함께)와 `downloader/attachments.js`입니다.
  이 컬럼을 도입하기 전에 수집한 구간에는 없습니다. 백필(`backfill.yml`)이나 범위 지정 수집으로 채웁니다.

## 본공고 참가 조건 컬럼

- 컬럼: `presmptPrce`(추정가격), `asignBdgtAmt`(배정예산), `cntrctCnclsMthdNm`(계약방법), `sucsfbidMthdNm`(낙찰자 결정방법),
  `bidMethdNm`(입찰방식), `cmmnSpldmdMethdNm`(공동수급 방식), `cmmnSpldmdCorpRgnLmtYn`·`indstrytyLmtYn`(지역·업종 제한 여부),
  `dcmtgOprtnDt`·`dcmtgOprtnPlce`(현장설명 일시·장소). 공고 목록 API 응답에 원래 있던 컬럼이라 raw에는 처음부터 있고,
  서비스 CSV에는 2026-12부터 싣습니다.
- 읽는 곳: `public/rows.js`가 값이 있는 것만 `row.conditions`에, 현장설명 일시는 `row.bidSchedule`에 싣고
  `public/bid-conditions.js`가 해석합니다(목록 필터·배지·상세 표). 관심사업 일정(`public/agenda.js`)도 현장설명 일시를 씁니다.
- 과거 구간은 다시 만들지 않습니다. 새벽 35일 재수집이 아직 마감 전인 공고를 모두 덮으므로 입찰 준비에 필요한 공고는
  하루 안에 채워집니다. 그 전 공고는 조건 필터를 걸면 빠지고, 상세에는 "저장된 참가 조건이 없습니다"가 나옵니다.
- 참가 가능 지역(지역제한 공고의 소재지 목록)은 이 응답에 없습니다. 공고문에서 확인하도록 안내합니다.

## 발주계획의 제약

발주계획(`plan`)은 사전공고·본공고와 같은 화면에서 같은 방식으로 조회되지만, **보유 범위가 소급되지 않습니다.**

발주계획현황 API는 조회 범위 파라미터를 받아 형식까지 검증하면서도(`YYYYMMDD`를 주면 `DATE Format 에러`) 결과를 거르지 않습니다. `orderBgnYm`/`orderEndYm`, `inqryBgnDt`/`inqryEndDt`, `PPSSrch` 변형, `inqryDiv` 1~4를 모두 시험했지만 어떤 범위를 넣어도 같은 응답이 옵니다. 실제로 돌아오는 것은 최근 며칠 안에 게시된 계획뿐입니다.

그래서 수집기는 이 모드를 스냅샷으로 다룹니다. 매 실행이 "지금 열려 있는 창"을 한 번 떠 오고, 게시일시(`nticeDt`)로 일자를 갈라 누적합니다. **과거는 받을 수 없고 수집을 시작한 시점부터 쌓입니다.**

이 성질 때문에 두 곳에 예외가 있습니다. 둘 다 없으면 크론이 돌 때마다 누적분이 사라집니다.

- `collector/collector.js`: `--no-resume`이 수집 구간을 비우는 `clearJobRange`를 스냅샷 모드에서는 건너뜁니다
- `uploader/upload.js`: `vanishedDaily`가 `RANGED_DAILY_KEY`(= `pre`·`bid`만)를 보므로, 로컬에 없는 원격 `plan` 키를 지우지 않습니다

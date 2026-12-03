// 서비스 파일의 컬럼 계약. 여기서 빠뜨린 컬럼은 조용히 사라져 재수집으로도 되돌아오지
// 않는다(원본은 data/raw에만 남는다). 특히 recordKey·recordDate가 쓰는 컬럼이 빠지면
// 증분 병합 자체가 깨진다.
const test = require("node:test");
const assert = require("node:assert/strict");
const { project } = require("./service-columns");

test("모드는 공고번호 컬럼으로 판별한다", () => {
  assert.deepEqual(project({ bidNtceNo: "1", 낙찰방법: "x" }), { bidNtceNo: "1" });
  assert.deepEqual(project({ bfSpecRgstNo: "1", 낙찰방법: "x" }), { bfSpecRgstNo: "1" });
  assert.deepEqual(project({ orderPlanUntyNo: "1", 낙찰방법: "x" }), { orderPlanUntyNo: "1" });
});

test("증분 병합이 쓰는 컬럼은 반드시 남는다", () => {
  // recordKey는 공고번호를, recordDate는 rgstDt/bidNtceDt/nticeDt를 본다.
  const bid = project({ bidNtceNo: "1", rgstDt: "2026-08-11 09:00:00", bidNtceDt: "2026-08-11 10:00:00" });
  assert.deepEqual(Object.keys(bid).sort(), ["bidNtceDt", "bidNtceNo", "rgstDt"]);
  const pre = project({ bfSpecRgstNo: "1", rgstDt: "2026-08-11 09:00:00" });
  assert.deepEqual(Object.keys(pre).sort(), ["bfSpecRgstNo", "rgstDt"]);
  const plan = project({ orderPlanUntyNo: "1", nticeDt: "2026-08-11 09:00:00" });
  assert.deepEqual(Object.keys(plan).sort(), ["nticeDt", "orderPlanUntyNo"]);
});

test("화면과 파이프라인이 읽는 컬럼을 남긴다", () => {
  const bid = project({
    bidNtceNo: "1", ntceKindNm: "물품", bidNtceNm: "서버", bidQlfctRgstDt: "2026-08-19 18:00:00",
    cmmnSpldmdAgrmntClseDt: "2026-08-19 18:00:00", bidBeginDt: "2026-08-20 09:00:00",
    bidClseDt: "2026-08-20 18:00:00", opengDt: "2026-08-21 10:00:00",
    dminsttCd: "B550001", dminsttNm: "기관", rlDminsttNm: "실수요기관", ntceInsttNm: "공고기관",
    ntceSpecDocUrl1: "https://example.go.kr/1", ntceSpecFileNm1: "규격서.hwp",
    ntceSpecDocUrl10: "https://example.go.kr/10", ntceSpecFileNm10: "붙임10.hwp",
    // 참가 조건은 상세 화면과 목록 필터가 쓴다.
    sucsfbidMthdNm: "적격심사", presmptPrce: "1000000", cmmnSpldmdMethdNm: "(전자)공동이행", dcmtgOprtnDt: "2026-08-18 10:00",
    // 아래는 조회 UI·downloader·converter·analyzer 어디서도 참조하지 않는다.
    ntceInsttOfclTelNo: "02-0000-0000", prearngPrceDcsnMthdNm: "복수예가",
  });
  for (const key of ["ntceKindNm", "bidNtceNm", "bidQlfctRgstDt", "cmmnSpldmdAgrmntClseDt", "bidBeginDt", "bidClseDt", "opengDt", "dminsttCd", "rlDminsttNm", "ntceSpecDocUrl1", "ntceSpecFileNm10", "sucsfbidMthdNm", "presmptPrce", "cmmnSpldmdMethdNm", "dcmtgOprtnDt"]) {
    assert.ok(key in bid, key);
  }
  for (const key of ["ntceInsttOfclTelNo", "prearngPrceDcsnMthdNm"]) assert.ok(!(key in bid), key);

  const plan = project({
    orderPlanUntyNo: "1", bizNm: "차세대 포털", orderYear: "2026", orderMnth: "7",
    orderInsttNm: "국민연금공단", orderInsttCd: "B490000", sumOrderAmt: "1200000000",
    orderPlanDtlUrl: "https://example.go.kr/plan/1", atchFileExistnceYn: "Y", bidNtceNoList: "20260701001",
    specItemNm1: "규격항목", ordererTelNo: "02-0000-0000",
  });
  for (const key of ["bizNm", "orderYear", "orderMnth", "orderInsttCd", "sumOrderAmt", "orderPlanDtlUrl", "atchFileExistnceYn", "bidNtceNoList"]) {
    assert.ok(key in plan, key);
  }
  for (const key of ["specItemNm1", "ordererTelNo"]) assert.ok(!(key in plan), key);
});

test("본공고는 수집기가 붙인 제안요청정보 첨부 컬럼을 남긴다", () => {
  const bid = project({ bidNtceNo: "1", eorderAtchFileUrl1: "https://www.g2b.go.kr/rfp/1", eorderAtchFileNm1: "제안요청서.hwp", eorderDocDivNm1: "제안요청서", eorderAtchFileUrl10: "https://www.g2b.go.kr/rfp/10" });
  for (const key of ["eorderAtchFileUrl1", "eorderAtchFileNm1", "eorderDocDivNm1", "eorderAtchFileUrl10"]) assert.ok(key in bid, key);
});

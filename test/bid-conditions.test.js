const test = require("node:test");
const assert = require("node:assert/strict");
const conditions = require("../public/bid-conditions.js");
const { createNoticeView } = require("../public/notice-view.js");
const { html, numberOf, format } = require("../public/format.js");
require("../public/rows.js");
const Rows = globalThis.GongRows;

// 나라장터 입찰공고정보서비스 응답에서 옮긴 실제 표기(2026-12-01 용역 공고 두 건).
const NEGOTIATION = { bidNtceNo: "R26BK01865565", bidNtceNm: "행사대행 선정", bidNtceDt: "2026-12-01 08:09:58", ntceKindNm: "취소공고",
  presmptPrce: "31818182", asignBdgtAmt: "35000000", cntrctCnclsMthdNm: "일반경쟁", bidMethdNm: "직찰/우편/상시",
  sucsfbidMthdNm: "협상에의한계약-협상에 의한 낙찰자 결정", cmmnSpldmdMethdNm: "(없음)공동수급불허", cmmnSpldmdCorpRgnLmtYn: "N", indstrytyLmtYn: "N", dcmtgOprtnDt: "", dcmtgOprtnPlce: "" };
const SOLE = { bidNtceNo: "R26BK01866309", bidNtceNm: "기술지원관 용역", bidNtceDt: "2026-12-01 06:40:18", ntceKindNm: "재공고",
  presmptPrce: "4397518182", asignBdgtAmt: "4863598890", cntrctCnclsMthdNm: "수의계약", bidMethdNm: "전자시담",
  sucsfbidMthdNm: "수의시담-일반경쟁->수의", cmmnSpldmdMethdNm: "(전자)공동이행", cmmnSpldmdCorpRgnLmtYn: "N", indstrytyLmtYn: "Y", dcmtgOprtnDt: "2026-12-02 14:00", dcmtgOprtnPlce: "서울청 3층" };
const rowsOf = (records) => Rows.scanObjects(records, "bid", Rows.makeCriteria({}), false).matched;

test("rows.js는 값이 있는 참가 조건만 싣고, 현장설명 일시는 일정에 넣는다", () => {
  const [negotiation, sole] = rowsOf([NEGOTIATION, SOLE]);
  assert.equal(negotiation.conditions.presmptPrce, "31818182");
  assert.ok(!("dcmtgOprtnPlce" in negotiation.conditions), "빈 값은 싣지 않는다");
  assert.equal(sole.bidSchedule.dcmtgOprtnDt, "2026-12-02 14:00");
  assert.equal(rowsOf([{ bidNtceNo: "OLD", bidNtceNm: "옛 수집", bidNtceDt: "2026-01-01" }])[0].conditions, undefined, "도입 전 파일에는 조건이 없다");
});

test("금액·계약방법·공동수급·결정방법을 나라장터 표기에서 해석한다", () => {
  const [negotiation, sole] = rowsOf([NEGOTIATION, SOLE]);
  assert.deepEqual(conditions.amountOf(negotiation), { value: 31818182, basis: "추정가격" });
  assert.equal(conditions.shortAmount(31818182), "3,182만");
  assert.equal(conditions.shortAmount(4397518182), "44억");
  assert.equal(conditions.contractOf(sole), "수의계약");
  assert.deepEqual(conditions.jointOf(negotiation), { allowed: false, text: "공동수급불허" });
  assert.deepEqual(conditions.jointOf(sole), { allowed: true, text: "공동이행" });
  assert.equal(conditions.amountOf({ mode: "bid", conditions: { asignBdgtAmt: "110000000" } }).basis, "배정예산");
  assert.equal(conditions.amountOf({ mode: "pre", conditions: { presmptPrce: "1" } }), null);
  assert.ok(conditions.matches(negotiation, { amount: "lt1", award: "negotiation", contract: "일반경쟁" }));
  assert.ok(!conditions.matches(negotiation, { joint: "allowed" }));
  assert.ok(!conditions.matches({ mode: "bid" }, { amount: "lt1" }), "조건 정보가 없으면 필터에서 뺀다");
});

test("상세 화면은 참가 조건 표와 현장설명회를 보이고, 정보가 없으면 원문 확인을 안내한다", () => {
  const view = createNoticeView({ html, numberOf, format, conditions });
  const [sole] = rowsOf([SOLE]);
  const output = view.renderBidSchedule(sole);
  assert.match(output, /현장설명회[\s\S]*2026-12-02 14:00/);
  assert.match(output, /<dt>추정가격<\/dt><dd>4,397,518,182원 \(44억\)<\/dd>/);
  assert.match(output, /<dt>낙찰자 결정방법<\/dt><dd>일반경쟁-&gt;수의<\/dd>/);
  assert.match(output, /<dt>공동수급<\/dt><dd>허용 · 공동이행<\/dd>/);
  assert.match(output, /<dt>업종 제한<\/dt><dd>있음/);
  assert.match(view.renderBidSchedule({ mode: "bid", bidSchedule: { bidClseDt: "2026-12-05" } }), /저장된 참가 조건이 없습니다/);
  assert.match(view.conditionBadges(sole), /44억[\s\S]*수의계약/);
  assert.equal(view.conditionBadges({ mode: "pre" }), "");
});

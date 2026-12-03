// 본공고 참가 조건(rows.js가 row.conditions에 싣는 원본 값)의 해석. 목록 필터·목록 배지·상세 화면이 함께 쓴다.
// 원본 값은 나라장터 표기 그대로다: 계약방법 "제한경쟁", 낙찰방법 "협상에의한계약-협상에 의한 낙찰자 결정",
// 공동수급 "(전자)공동이행"·"(없음)공동수급불허", 여부 컬럼 "Y"/"N".
(function (scope) {
  "use strict";
  const EOK = 100000000;
  // 금액 구간은 추정가격 기준이다. 추정가격이 비면 배정예산으로 본다(부가세 포함이라 조금 크다).
  const AMOUNT_BANDS = {
    "lt1": { label: "1억 미만", min: 0, max: EOK },
    "1to5": { label: "1억~5억", min: EOK, max: 5 * EOK },
    "5to20": { label: "5억~20억", min: 5 * EOK, max: 20 * EOK },
    "20to100": { label: "20억~100억", min: 20 * EOK, max: 100 * EOK },
    "ge100": { label: "100억 이상", min: 100 * EOK, max: Infinity },
  };
  const CONTRACTS = ["일반경쟁", "제한경쟁", "지명경쟁", "수의계약"];
  const AWARDS = { negotiation: { label: "협상에 의한 계약", test: /협상/ }, qualification: { label: "적격심사", test: /적격/ }, lowest: { label: "최저가", test: /최저가/ } };

  const conditionsOf = (row) => (row && row.mode === "bid" && row.conditions) || null;
  function amountOf(row) {
    const c = conditionsOf(row);
    if (!c) return null;
    for (const key of ["presmptPrce", "asignBdgtAmt"]) { const value = Number(String(c[key] || "").replace(/,/g, "")); if (Number.isFinite(value) && value > 0) return { value, basis: key === "presmptPrce" ? "추정가격" : "배정예산" }; }
    return null;
  }
  function contractOf(row) { const text = conditionsOf(row)?.cntrctCnclsMthdNm || ""; return CONTRACTS.find((name) => text.includes(name)) || text; }
  // 공동수급 허용: 명시적으로 불허가 아니고 값이 있어야 허용으로 본다. 값이 없으면 판단하지 않는다(null).
  function jointOf(row) {
    const text = conditionsOf(row)?.cmmnSpldmdMethdNm || "";
    if (!text) return null;
    // "(전자)공동이행"의 앞 괄호는 접수 방식이라 떼고 보인다. "(없음)공동수급불허"는 불허다.
    return { allowed: !/불허/.test(text), text: text.replace(/^\([^)]*\)/, "") || text };
  }
  function awardOf(row) { return conditionsOf(row)?.sucsfbidMthdNm || ""; }

  // 1.0억처럼 끝자리 0은 떼고, 1억 미만은 만 원 단위로 보인다.
  function shortAmount(value) {
    if (!Number.isFinite(value) || value <= 0) return "";
    if (value >= EOK) return `${(Math.round(value / EOK * 10) / 10).toString()}억`;
    return `${Math.round(value / 10000).toLocaleString("ko-KR")}만`;
  }

  // 목록 필터 판정. 조건이 비어 있으면 통과하고, 조건이 있는데 행에 그 정보가 없으면 뺀다.
  function matches(row, filter = {}) {
    if (filter.amount && filter.amount !== "all") {
      const band = AMOUNT_BANDS[filter.amount], amount = amountOf(row);
      if (!band || !amount || amount.value < band.min || amount.value >= band.max) return false;
    }
    if (filter.contract && filter.contract !== "all" && contractOf(row) !== filter.contract) return false;
    if (filter.joint === "allowed") { const joint = jointOf(row); if (!joint || !joint.allowed) return false; }
    if (filter.award && filter.award !== "all") { const award = AWARDS[filter.award]; if (!award || !award.test.test(awardOf(row))) return false; }
    return true;
  }
  const active = (filter = {}) => Boolean((filter.amount && filter.amount !== "all") || (filter.contract && filter.contract !== "all") || filter.joint === "allowed" || (filter.award && filter.award !== "all"));

  // 상세 화면의 참가 조건 표. [이름, 값] 목록이며 값이 없는 줄은 뺀다.
  function details(row) {
    const c = conditionsOf(row);
    if (!c) return [];
    const won = (key) => { const value = Number(String(c[key] || "").replace(/,/g, "")); return Number.isFinite(value) && value > 0 ? `${value.toLocaleString("ko-KR")}원 (${shortAmount(value)})` : ""; };
    const yn = (key, yes, no) => (c[key] === "Y" ? yes : c[key] === "N" ? no : "");
    const joint = jointOf(row);
    return [
      ["추정가격", won("presmptPrce")],
      ["배정예산", won("asignBdgtAmt")],
      ["계약방법", c.cntrctCnclsMthdNm || ""],
      ["낙찰자 결정방법", (c.sucsfbidMthdNm || "").replace(/^[^-]*-/, "") || c.sucsfbidMthdNm || ""],
      ["입찰방식", c.bidMethdNm || ""],
      ["공동수급", joint ? `${joint.allowed ? "허용" : "불허"}${joint.allowed && joint.text ? ` · ${joint.text}` : ""}` : ""],
      ["공동수급 업체 지역제한", yn("cmmnSpldmdCorpRgnLmtYn", "있음", "없음")],
      ["업종 제한", yn("indstrytyLmtYn", "있음 (공고문에서 업종 확인)", "없음")],
      ["현장설명 장소", c.dcmtgOprtnPlce || ""],
    ].filter((item) => item[1]);
  }

  const api = { AMOUNT_BANDS, CONTRACTS, AWARDS, amountOf, contractOf, jointOf, awardOf, shortAmount, matches, active, details };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  scope.GongBidConditions = api;
})(typeof self === "undefined" ? globalThis : self);

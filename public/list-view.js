// 조회 결과의 보기 옵션(정렬·마감 필터)과 마감 D-day. 다시 내려받지 않고 이미 받은 결과에만 적용한다.
// 날짜는 저장 형식 그대로 타임존 표기 없는 KST 벽시계 문자열이라 기기 시간대가 아니라 KST로 센다.
(function (scope) {
  "use strict";
  const SORTS = ["published", "close"], CLOSINGS = ["all", "open", "soon"];
  const SOON_DAYS = 3;
  const DAY_MS = 86400000;

  // 본공고 참가 조건 필터(금액 구간·계약방법·공동수급·낙찰자 결정방법)는 bid-conditions.js가 판정한다.
  function createListView({ storage = null, now = () => Date.now(), storageKey = "gong-go:list-view", conditions = scope.GongBidConditions } = {}) {
    const CHOICES = {
      sort: SORTS, closing: CLOSINGS,
      amount: ["all", ...Object.keys(conditions?.AMOUNT_BANDS || {})],
      contract: ["all", ...(conditions?.CONTRACTS || [])],
      joint: ["all", "allowed"],
      linked: ["all", "yes", "no"],
      award: ["all", ...Object.keys(conditions?.AWARDS || {})],
    };
    let options = { sort: "published", closing: "all", amount: "all", contract: "all", joint: "all", award: "all", linked: "all" };
    const accept = (next) => { for (const key in CHOICES) if (CHOICES[key].includes(next?.[key])) options = { ...options, [key]: next[key] }; };
    try { accept(JSON.parse(storage?.getItem(storageKey) || "null")); } catch {}

    function set(next) {
      accept(next);
      try { storage?.setItem(storageKey, JSON.stringify(options)); } catch {}
      return { ...options };
    }

    // "2026-12-05 10:00:00"·"202612051000" 모두 숫자 12자리(YYYYMMDDHHMM)로 맞춘다. 시각이 없으면 그날 끝으로 본다.
    function closeKey(row) {
      const digits = String(row?.closeAt || "").replace(/\D/g, "");
      if (digits.length < 8) return "";
      return digits.length >= 12 ? digits.slice(0, 12) : `${digits.slice(0, 8)}2359`;
    }
    function nowKey() {
      const kst = new Date(now() + 9 * 3600000).toISOString();
      return `${kst.slice(0, 4)}${kst.slice(5, 7)}${kst.slice(8, 10)}${kst.slice(11, 13)}${kst.slice(14, 16)}`;
    }
    const dayOf = (key) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)));

    // 마감까지 남은 날(KST 날짜 차). 마감 시각이 지났으면 closed, 마감 정보가 없으면 null.
    function deadline(row, current = nowKey()) {
      if (row?.mode === "plan") return null;
      const key = closeKey(row);
      if (!key) return null;
      if (key < current) return { closed: true, days: -1, label: "마감" };
      const days = Math.round((dayOf(key) - dayOf(current)) / DAY_MS);
      return { closed: false, days, label: days === 0 ? "D-day" : `D-${days}` };
    }

    // 정렬은 안정적이어야 한다 — 같은 마감 시각끼리는 원래 순서(게시일 최신순)를 지킨다.
    // withConditions: 본공고를 볼 때만 참가 조건 필터를 건다. 사전공고에는 그 정보가 없어 전부 빠지게 된다.
    function apply(rows, { withConditions = false, plan = false } = {}) {
      const list = Array.isArray(rows) ? rows : [];
      // 발주계획에는 마감일이 없다. 공고 연결 여부만 거른다(bidNtceNoList가 차 있으면 공고가 게시된 계획이다).
      if (plan) return options.linked === "all" ? list : list.filter((row) => Boolean(String(row.linkedNotices || "").trim()) === (options.linked === "yes"));
      const filterConditions = withConditions && conditions && conditions.active(options);
      if (options.sort === "published" && options.closing === "all" && !filterConditions) return list;
      const current = nowKey();
      let result = list;
      if (filterConditions) result = result.filter((row) => conditions.matches(row, options));
      if (options.closing !== "all") {
        result = result.filter((row) => {
          const info = deadline(row, current);
          if (!info || info.closed) return false;
          return options.closing === "open" || info.days <= SOON_DAYS;
        });
      }
      if (options.sort === "close") {
        // 마감 전 → 마감 지남 → 마감 정보 없음 순. 마감 전은 가까운 순, 지난 것은 최근에 지난 순이다.
        const rank = (row) => { const key = closeKey(row); return !key ? 2 : key < current ? 1 : 0; };
        result = result.map((row, index) => ({ row, index, rank: rank(row), key: closeKey(row) }))
          .sort((a, b) => a.rank - b.rank || (a.rank === 0 ? cmp(a.key, b.key) : a.rank === 1 ? cmp(b.key, a.key) : 0) || a.index - b.index)
          .map((entry) => entry.row);
      }
      return result;
    }
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

    return { get: () => ({ ...options }), set, apply, deadline, SOON_DAYS };
  }

  const api = { createListView };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  scope.GongListView = api;
})(typeof self === "undefined" ? globalThis : self);

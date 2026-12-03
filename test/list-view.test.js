const test = require("node:test");
const assert = require("node:assert/strict");
const { createListView } = require("../public/list-view.js");

// KST 2026-12-03 10:00 = UTC 01:00.
const NOW = Date.parse("2026-12-03T01:00:00Z");
const view = (storage) => createListView({ now: () => NOW, storage });
const row = (closeAt, title = closeAt) => ({ mode: "bid", title, closeAt });

test("마감 D-day는 KST 날짜로 세고, 지난 마감과 마감 정보 없는 행을 구분한다", () => {
  const { deadline } = view();
  assert.deepEqual(deadline(row("2026-12-03 18:00:00")), { closed: false, days: 0, label: "D-day" });
  assert.equal(deadline(row("2026-12-06 10:00")).label, "D-3");
  assert.equal(deadline(row("2026-12-03 09:59")).label, "마감");
  // 시각이 없으면 그날 끝으로 본다 — 오늘 날짜만 있는 마감은 아직 지나지 않았다.
  assert.equal(deadline(row("20261203")).label, "D-day");
  assert.equal(deadline(row("")), null);
  assert.equal(deadline({ mode: "plan", closeAt: "2026-12-05" }), null, "발주계획에는 마감이 없다");
});

test("기본 보기는 받은 순서를 그대로 둔다", () => {
  const rows = [row("2026-12-10"), row("2026-12-04")];
  assert.equal(view().apply(rows), rows);
});

test("마감 임박순은 마감 전(가까운 순) → 지난 마감(최근 순) → 마감 없음, 같은 시각은 원래 순서", () => {
  const list = view();
  list.set({ sort: "close" });
  const rows = [row("", "없음"), row("2026-12-01", "지남-오래"), row("2026-12-10", "10일"), row("2026-12-02", "지남-최근"), row("2026-12-05 10:00", "5일-a"), row("2026-12-05 10:00", "5일-b")];
  assert.deepEqual(list.apply(rows).map((item) => item.title), ["5일-a", "5일-b", "10일", "지남-최근", "지남-오래", "없음"]);
});

test("마감 필터는 지난 마감과 마감 정보 없는 행을 빼고, 3일 이내는 D-3까지 남긴다", () => {
  const list = view();
  const rows = [row("2026-12-02"), row("2026-12-03 23:00"), row("2026-12-06 09:00"), row("2026-12-07"), row("")];
  list.set({ closing: "open" });
  assert.equal(list.apply(rows).length, 3);
  list.set({ closing: "soon" });
  assert.deepEqual(list.apply(rows).map((item) => item.closeAt), ["2026-12-03 23:00", "2026-12-06 09:00"]);
});

test("보기 옵션은 저장되고 잘못된 값은 무시한다", () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  view(storage).set({ sort: "close", closing: "nope" });
  assert.deepEqual(view(storage).get(), { sort: "close", closing: "all" });
  store.set("gong-go:list-view", "{broken");
  assert.deepEqual(view(storage).get(), { sort: "published", closing: "all" });
});

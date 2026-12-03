const test = require("node:test");
const assert = require("node:assert/strict");
const { createAgenda, events, parseWall } = require("../public/agenda.js");
const { createTracked } = require("../public/tracked.js");
const { html } = require("../public/format.js");

// KST 2026-12-03 10:00.
const NOW = Date.parse("2026-12-03T01:00:00Z");
const agenda = createAgenda({ html, now: () => NOW });
const item = (id, schedule, extra = {}) => ({ id: `bid:${id}`, savedFrom: "bid", savedNo: id, title: `사업 ${id}`, institution: "기관", detailUrl: "https://www.g2b.go.kr/x?a=1", schedule, result: null, ...extra });

test("KST 벽시계 문자열을 읽고, 시각이 없으면 종일 일정으로 둔다", () => {
  assert.deepEqual(parseWall("2026-12-05 10:30:00"), { at: Date.parse("2026-12-05T01:30:00Z"), allDay: false, day: "2026-12-05", time: "10:30" });
  assert.equal(parseWall("20261205").allDay, true);
  assert.equal(parseWall("2026-02-30 10:00"), null);
  assert.equal(parseWall(""), null);
});

test("일정은 시각순, 같은 시각은 절차 순서이고 끝난 사업과 재공고로 바뀐 사업은 뺀다", () => {
  const list = events([
    item("A", { bidClseDt: "2026-12-05 10:00", bidQlfctRgstDt: "2026-12-05 10:00", opengDt: "2026-12-05 11:00" }),
    item("B", { bidClseDt: "2026-12-04 10:00" }, { result: { current: { bidNtceNo: "B", state: "opened" } } }),
    item("C", { bidClseDt: "2026-12-04 10:00" }, { result: { current: { bidNtceNo: "C-2", state: "before" } } }),
    item("D", { bidClseDt: "2026-12-04 09:00" }, { result: { current: { bidNtceNo: "D", state: "before" } } }),
  ]);
  assert.deepEqual(list.map((event) => `${event.itemId}:${event.label}`), ["bid:D:입찰서 제출 마감", "bid:A:입찰참가자격 등록 마감", "bid:A:입찰서 제출 마감", "bid:A:개찰"]);
});

test("다가오는 일정 목록은 지난 시각을 빼고 날짜별로 묶어 D-day를 단다", () => {
  const items = [item("A", { bidClseDt: "2026-12-03 09:00", opengDt: "2026-12-03 15:00", bidBeginDt: "2026-12-10 09:00" })];
  const output = agenda.renderList(items);
  assert.doesNotMatch(output, /입찰서 제출 마감/, "오늘 09:00 마감은 이미 지났다");
  assert.match(output, /D-day[\s\S]*12월 3일 \(목\)[\s\S]*개찰/);
  assert.match(output, /D-7[\s\S]*12월 10일 \(목\)[\s\S]*입찰서 제출 시작/);
  assert.match(agenda.renderList([]), /다가오는 입찰 일정이 없습니다/);
});

test("월 달력은 1일의 요일부터 채우고 오늘과 일정 있는 날을 표시하며 사업명은 이스케이프한다", () => {
  const output = agenda.renderMonth([item("A", { bidClseDt: "2026-12-05 10:00" }, { title: "<b>서버</b>" })], "2026-12");
  // 2026-12-01은 화요일이라 앞에 빈 칸 두 개.
  assert.match(output, /<tr><td class="cal-empty"><\/td><td class="cal-empty"><\/td><td class="cal-day cal-past"><span class="cal-num">1</);
  assert.match(output, /cal-day cal-today"><span class="cal-num">3</);
  assert.match(output, /cal-has"><span class="cal-num">5<\/span><span class="cal-event" title="10:00 입찰서 제출 마감 · &lt;b&gt;서버&lt;\/b&gt;">입찰 마감</);
  assert.equal(agenda.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(agenda.shiftMonth("2026-01", -1), "2025-12");
});

test(".ics는 다가오는 일정만 UTC로 쓰고, 특수문자를 이스케이프하고, 75옥텟에서 글자를 깨지 않고 접는다", () => {
  const long = "가".repeat(40);
  const text = agenda.ics([item("A", { bidClseDt: "2026-12-05 10:00", opengDt: "2026-12-01 10:00", bidQlfctRgstDt: "20261204" }, { title: `${long}, 1;2` })]);
  assert.match(text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(text, /\r\nEND:VCALENDAR\r\n$/);
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, 2, "지난 개찰은 넣지 않는다");
  assert.match(text, /DTSTART:20261205T010000Z/);
  assert.match(text, /DTSTART;VALUE=DATE:20261204\r\nDTEND;VALUE=DATE:20261205/);
  assert.match(text, /TRIGGER:-P1D/);
  const lines = text.split("\r\n");
  for (const line of lines) assert.ok(Buffer.byteLength(line) <= 75, `75옥텟 초과: ${line}`);
  const unfolded = text.replace(/\r\n /g, "");
  assert.ok(unfolded.includes(`SUMMARY:[입찰서 제출 마감] ${long}\\, 1\\;2`));
  assert.ok(!unfolded.includes("�"));
});

test("관심사업은 본공고 저장 때 참가자격 등록·협정·입찰 시작 일정까지 보관한다", () => {
  const data = new Map();
  const tracked = createTracked({ storage: { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) }, html, fetchJson: async () => ({}) });
  tracked.toggle({ mode: "bid", announcementNumber: "R26BK1", title: "서버", institution: "기관", closeAt: "2026-12-05 10:00", bidSchedule: { bidQlfctRgstDt: "2026-12-04 18:00", cmmnSpldmdAgrmntClseDt: "2026-12-04 18:00", bidBeginDt: "2026-12-01 09:00", bidClseDt: "2026-12-05 10:00", opengDt: "2026-12-05 11:00", bidNtceDt: "2026-11-28" } });
  assert.deepEqual(tracked.items()[0].schedule, { bidQlfctRgstDt: "2026-12-04 18:00", cmmnSpldmdAgrmntClseDt: "2026-12-04 18:00", bidBeginDt: "2026-12-01 09:00", bidClseDt: "2026-12-05 10:00", opengDt: "2026-12-05 11:00" });
});

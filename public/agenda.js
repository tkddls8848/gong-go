// 관심사업의 입찰 일정을 할 일 목록·월 달력·iCalendar(.ics) 파일로 만든다. 저장하지 않고 관심사업 목록에서 매번 계산한다.
// 일정 문자열은 저장 형식 그대로 타임존 표기 없는 KST 벽시계다("2026-12-05 10:00:00").
(function (scope) {
  "use strict";
  const KST = 9 * 3600000, DAY = 86400000;
  // 화면에 늘어놓는 순서이기도 하다. 같은 시각이면 이 순서로 놓는다.
  const KINDS = [
    ["opninRgstClseDt", "사전규격 의견등록 마감"],
    ["dcmtgOprtnDt", "현장설명회"],
    ["bidQlfctRgstDt", "입찰참가자격 등록 마감"],
    ["cmmnSpldmdAgrmntClseDt", "공동수급 협정 마감"],
    ["bidBeginDt", "입찰서 제출 시작"],
    ["bidClseDt", "입찰서 제출 마감"],
    ["opengDt", "개찰"],
  ];
  const ENDED = new Set(["opened", "failed"]);

  // "YYYY-MM-DD[ HH:MM[:SS]]" 또는 숫자만 12~14자리를 KST 기준 UTC ms로 바꾼다. 시각이 없으면 그날 00:00이 아니라
  // 시각 미상으로 보고 allDay를 세운다 — 마감 시각을 지어내지 않는다.
  function parseWall(value) {
    const digits = String(value || "").replace(/\D/g, "");
    if (digits.length < 8) return null;
    const [y, mo, d] = [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].map(Number);
    const allDay = digits.length < 12;
    const h = allDay ? 0 : Number(digits.slice(8, 10)), mi = allDay ? 0 : Number(digits.slice(10, 12));
    const ms = Date.UTC(y, mo - 1, d, h, mi) - KST;
    const check = new Date(ms + KST);
    if (!Number.isFinite(ms) || check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
    return { at: ms, allDay, day: `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`, time: allDay ? "" : `${digits.slice(8, 10)}:${digits.slice(10, 12)}` };
  }
  const kstDay = (ms) => new Date(ms + KST).toISOString().slice(0, 10);
  const dayIndex = (day) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY;

  // 관심사업 항목 → 일정 목록. 끝난 사업(개찰·유찰)과 재공고로 현재 공고가 바뀐 사업은 저장한 일정이 그 공고의
  // 것이 아니라서 뺀다. 사전규격 단계에서 본공고로 넘어간 사업도 의견등록 마감은 지난 일이라 자연히 과거가 된다.
  function events(items) {
    const out = [];
    for (const item of Array.isArray(items) ? items : []) {
      const current = item?.result?.current;
      if (current && (ENDED.has(current.state) || current.bidNtceNo !== item.savedNo)) continue;
      const schedule = item?.schedule || {};
      KINDS.forEach(([key, label], order) => {
        const parsed = parseWall(schedule[key]);
        if (!parsed) return;
        out.push({ id: `${item.id}:${key}`, itemId: item.id, key, label, order, title: String(item.title || ""), institution: String(item.institution || ""), detailUrl: String(item.detailUrl || ""), number: String(item.savedNo || ""), ...parsed });
      });
    }
    return out.sort((a, b) => a.at - b.at || a.order - b.order || a.title.localeCompare(b.title));
  }

  function createAgenda({ html, now = () => Date.now() } = {}) {
    const escape = html || ((value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]));
    const ddayText = (day, today) => { const diff = dayIndex(day) - dayIndex(today); return diff === 0 ? "D-day" : diff > 0 ? `D-${diff}` : `D+${-diff}`; };
    const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
    const dateLabel = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 (${WEEK[new Date(`${day}T00:00:00Z`).getUTCDay()]})`;

    // 다가오는 일정: 오늘 이후(오늘 포함, 지난 시각은 뺀다). 시각이 없는 일정은 그날이 끝날 때까지 남긴다.
    function upcoming(items, nowMs = now()) {
      const today = kstDay(nowMs);
      return events(items).filter((event) => event.allDay ? event.day >= today : event.at >= nowMs);
    }

    function renderList(items, nowMs = now()) {
      const list = upcoming(items, nowMs), today = kstDay(nowMs);
      if (!list.length) return '<p class="tracked-empty">다가오는 입찰 일정이 없습니다. 관심사업에 저장한 공고의 마감·개찰 일정이 여기 모입니다.</p>';
      const groups = new Map();
      for (const event of list) { if (!groups.has(event.day)) groups.set(event.day, []); groups.get(event.day).push(event); }
      return '<ol class="agenda-list">' + [...groups].map(([day, dayEvents]) => {
        const dday = ddayText(day, today), soon = dayIndex(day) - dayIndex(today) <= 3;
        return `<li class="agenda-day"><p class="agenda-date"><span class="dday-badge ${soon ? "soon" : "open"}">${escape(dday)}</span> ${escape(dateLabel(day))}</p><ul>` + dayEvents.map((event) =>
          `<li class="agenda-item"><span class="agenda-time">${escape(event.time || "시각 미정")}</span><span class="agenda-kind">${escape(event.label)}</span><span class="agenda-title">${escape(event.title || "(사업명 없음)")}</span><span class="agenda-inst">${escape(event.institution)}</span></li>`).join("") + "</ul></li>";
      }).join("") + "</ol>";
    }

    // 월 달력. month는 "YYYY-MM". 칸마다 그날의 일정 수와 종류를 짧게 적는다(지난 일정도 보인다).
    function renderMonth(items, month, nowMs = now()) {
      const [year, mon] = month.split("-").map(Number);
      const first = Date.UTC(year, mon - 1, 1), days = new Date(Date.UTC(year, mon, 0)).getUTCDate();
      const lead = new Date(first).getUTCDay(), today = kstDay(nowMs);
      const byDay = new Map();
      for (const event of events(items)) if (event.day.startsWith(month)) { if (!byDay.has(event.day)) byDay.set(event.day, []); byDay.get(event.day).push(event); }
      const cells = [];
      for (let i = 0; i < lead; i += 1) cells.push('<td class="cal-empty"></td>');
      for (let d = 1; d <= days; d += 1) {
        const day = `${month}-${String(d).padStart(2, "0")}`, list = byDay.get(day) || [];
        const classes = ["cal-day", day === today ? "cal-today" : "", day < today ? "cal-past" : "", list.length ? "cal-has" : ""].filter(Boolean).join(" ");
        const body = list.slice(0, 3).map((event) => `<span class="cal-event" title="${escape(`${event.time || "시각 미정"} ${event.label} · ${event.title}`)}">${escape(event.label.replace(/^입찰서 제출 /, "입찰 ").replace(/^사전규격 /, ""))}</span>`).join("") + (list.length > 3 ? `<span class="cal-more">+${list.length - 3}</span>` : "");
        cells.push(`<td class="${classes}"><span class="cal-num">${d}</span>${body}</td>`);
      }
      while (cells.length % 7) cells.push('<td class="cal-empty"></td>');
      const rows = [];
      for (let i = 0; i < cells.length; i += 7) rows.push(`<tr>${cells.slice(i, i + 7).join("")}</tr>`);
      return `<table class="agenda-calendar" aria-label="${year}년 ${mon}월 입찰 일정"><thead><tr>${WEEK.map((name) => `<th>${name}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
    }

    function shiftMonth(month, amount) { const [y, m] = month.split("-").map(Number); const date = new Date(Date.UTC(y, m - 1 + amount, 1)); return date.toISOString().slice(0, 7); }

    // RFC 5545. 시각이 있는 일정은 UTC(Z)로, 시각이 없는 일정은 종일 일정으로 쓴다. 지난 일정은 넣지 않는다.
    function ics(items, nowMs = now()) {
      const stamp = utc(nowMs);
      const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//gong-go//bid agenda//KO", "CALSCALE:GREGORIAN", "X-WR-CALNAME:관심사업 입찰 일정"];
      for (const event of upcoming(items, nowMs)) {
        lines.push("BEGIN:VEVENT", `UID:${icsText(event.id)}@gong-go`, `DTSTAMP:${stamp}`);
        if (event.allDay) { const d = event.day.replaceAll("-", ""); lines.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${new Date((dayIndex(event.day) + 1) * DAY).toISOString().slice(0, 10).replaceAll("-", "")}`); }
        else lines.push(`DTSTART:${utc(event.at)}`, `DTEND:${utc(event.at + 30 * 60000)}`);
        lines.push(`SUMMARY:${icsText(`[${event.label}] ${event.title}`)}`);
        lines.push(`DESCRIPTION:${icsText([event.institution, event.number ? `공고번호 ${event.number}` : "", event.detailUrl].filter(Boolean).join("\n"))}`);
        if (/^https?:\/\//i.test(event.detailUrl)) lines.push(`URL:${icsText(event.detailUrl)}`);
        // 마감 하루 전에 알린다. 캘린더 앱이 지원하면 그대로 쓰인다.
        if (event.key !== "bidBeginDt" && event.key !== "opengDt") lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(`${event.label} 하루 전`)}`, "TRIGGER:-P1D", "END:VALARM");
        lines.push("END:VEVENT");
      }
      lines.push("END:VCALENDAR");
      return lines.map(fold).join("\r\n") + "\r\n";
    }
    const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const icsText = (value) => String(value).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    // 한 줄은 75옥텟까지. 한글은 3바이트라 글자 수가 아니라 UTF-8 바이트로 접고, 글자 중간에서 자르지 않는다.
    function fold(line) {
      const encoder = new TextEncoder();
      if (encoder.encode(line).length <= 75) return line;
      const parts = []; let current = "", size = 0, limit = 75;
      for (const char of line) {
        const bytes = encoder.encode(char).length;
        if (size + bytes > limit) { parts.push(current); current = ""; size = 0; limit = 74; }
        current += char; size += bytes;
      }
      parts.push(current);
      return parts.join("\r\n ");
    }

    return { events, upcoming, renderList, renderMonth, shiftMonth, ics, monthOf: (nowMs = now()) => kstDay(nowMs).slice(0, 7) };
  }

  const api = { createAgenda, events, parseWall };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  scope.GongAgenda = api;
})(typeof self === "undefined" ? globalThis : self);

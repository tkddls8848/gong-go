// 조회 화면(app.js)과 검색 워커(search-worker.js)가 함께 쓰는 CSV 파서와 행 모델.
// 문서에서는 <script>로, 워커에서는 importScripts로 읽히므로 self에 붙인다.
//
// 여기가 1년 조회의 비용이 거의 전부 몰리는 곳이다. 설계 원칙은 두 가지다.
//   1. 셀을 문자열 배열로만 읽고, 조건을 통과한 행만 객체로 만든다.
//   2. 조건 검사는 컬럼 이름이 아니라 파일마다 한 번 구한 컬럼 번호로 한다.
(function (scope) {
  "use strict";

  const QUOTE = 34, COMMA = 44, LF = 10, CR = 13, EQUALS = 61;

  // collector/csv-record.js와 같은 규칙의 읽기 전용 사본(slice 기반 파서). 예전 프런트 파서는 셀을 한 글자씩
  // 이어붙여(cell += text[i++]) 1년 조회에서 수천만 번의 문자열 재할당을 냈다.
  function parseLines(text) {
    const rows = [];
    const length = text.length;
    let row = [], index = 0, pending = false;
    while (index < length) {
      let cell;
      if (text.charCodeAt(index) === QUOTE) {
        index += 1;
        let start = index;
        cell = "";
        for (;;) {
          const quote = text.indexOf('"', index);
          if (quote === -1) throw new Error("CSV 인용 필드가 닫히지 않았습니다.");
          if (text.charCodeAt(quote + 1) === QUOTE) { cell += text.slice(start, quote + 1); index = quote + 2; start = index; continue; }
          cell += text.slice(start, quote);
          index = quote + 1;
          const next = text.charCodeAt(index);
          if (index < length && next !== COMMA && next !== LF && next !== CR) throw new Error("CSV 인용 필드 뒤 구분자가 올바르지 않습니다.");
          break;
        }
      } else {
        let end = index;
        while (end < length) { const code = text.charCodeAt(end); if (code === COMMA || code === LF || code === CR) break; end += 1; }
        cell = text.slice(index, end);
        index = end;
      }
      row.push(unformula(cell));
      pending = true;
      const code = text.charCodeAt(index);
      if (code === COMMA) { index += 1; if (index === length) row.push(""); continue; }
      if (code === LF || code === CR) {
        if (code === CR && text.charCodeAt(index + 1) === LF) index += 1;
        index += 1;
        if (row.some(Boolean)) rows.push(row);
        row = [];
        pending = false;
      }
    }
    if (pending) rows.push(row);
    return rows;
  }

  // Excel 텍스트 강제 수식(="...")을 벗긴다. 대부분의 셀은 첫 글자가 =가 아니라 여기서 끝난다.
  function unformula(value) {
    if (value.length < 3 || value.charCodeAt(0) !== EQUALS) return value;
    return value.charCodeAt(1) === QUOTE && value.charCodeAt(value.length - 1) === QUOTE ? value.slice(2, -1) : value;
  }

  function parseTable(text) {
    const rows = parseLines(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    return { header: rows.length ? rows[0] : [], rows: rows.slice(1) };
  }

  // 화면이 쓰는 값마다 원본 컬럼 후보를 앞선 것부터 적는다. 빈 값이면 다음 후보로 넘어간다
  // (예전 displayRow의 `row.rlDminsttNm || row.dminsttNm || ""`과 같은 규칙이다).
  const FIELDS = {
    pre: { number: ["bfSpecRgstNo"], institution: ["rlDminsttNm", "dminsttNm"], code: ["dminsttCd"], type: ["bsnsDivNm"], title: ["prdctClsfcNoNm", "bidNtceNm"], published: ["rgstDt", "bidNtceDt"], close: ["opninRgstClseDt", "bidClseDt"] },
    bid: { number: ["bidNtceNo"], institution: ["rlDminsttNm", "dminsttNm"], code: ["dminsttCd"], type: ["ntceKindNm"], title: ["prdctClsfcNoNm", "bidNtceNm"], published: ["rgstDt", "bidNtceDt"], close: ["opninRgstClseDt", "bidClseDt"], detail: ["bidNtceDtlUrl", "bidNtceUrl"] },
    plan: { number: ["orderPlanUntyNo"], institution: ["orderInsttNm", "totlmngInsttNm"], code: ["orderInsttCd"], type: ["bsnsDivNm"], title: ["bizNm", "prdctClsfcNoNm"], published: ["nticeDt"], close: [] },
  };
  const BID_SCHEDULE = ["bidNtceDt", "dcmtgOprtnDt", "bidQlfctRgstDt", "cmmnSpldmdAgrmntClseDt", "bidBeginDt", "bidClseDt", "opengDt"];
  // 본공고 참가 조건(collector/service-columns.js). 2026-12 도입 전에 수집한 파일에는 없어 값이 있을 때만 싣는다.
  const BID_CONDITIONS = ["presmptPrce", "asignBdgtAmt", "cntrctCnclsMthdNm", "sucsfbidMthdNm", "bidMethdNm", "cmmnSpldmdMethdNm", "cmmnSpldmdCorpRgnLmtYn", "indstrytyLmtYn", "dcmtgOprtnPlce"];
  // 첨부 URL·이름 컬럼은 번호가 붙은 계열이다. 발주계획에는 아예 없다(상세 링크만 준다).
  const FILE_SERIES = { pre: { url: "specDocFileUrl", name: "specDocFileNm", count: 5 }, bid: { url: "ntceSpecDocUrl", name: "ntceSpecFileNm", count: 10 } };
  // 본공고의 제안요청정보 첨부. 공고 목록 API에는 없고 수집기가 e발주 첨부파일정보에서 받아 붙인
  // 계열이다(collector/eorder-files.js). 문서 구분("제안요청서"·"기타문서")이 함께 온다.
  const RFP_SERIES = { url: "eorderAtchFileUrl", name: "eorderAtchFileNm", kind: "eorderDocDivNm", count: 10 };
  const PLAN_EXTRA = ["orderYear", "orderMnth", "sumOrderAmt", "cntrctMthdNm", "prcrmntMethd", "orderPlanDtlUrl", "atchFileExistnceYn", "bidNtceNoList"];

  // 파일 하나당 한 번만 부른다. 이후 행 검사는 문자열 비교 없이 배열 첨자만 쓴다.
  function columnsFor(header, mode) {
    const at = new Map();
    for (let i = 0; i < header.length; i += 1) if (!at.has(header[i])) at.set(header[i], i);
    const pick = (names) => (names || []).map((name) => at.get(name)).filter((index) => index !== undefined);
    const fields = FIELDS[mode] || FIELDS.bid;
    const columns = { mode, number: pick(fields.number), institution: pick(fields.institution), code: pick(fields.code), type: pick(fields.type), title: pick(fields.title), published: pick(fields.published), close: pick(fields.close), detail: pick(fields.detail), files: [], schedule: {}, extra: {} };
    const series = FILE_SERIES[mode];
    if (series) {
      for (let i = 1; i <= series.count; i += 1) {
        const url = at.get(`${series.url}${i}`);
        if (url !== undefined) columns.files.push({ url, name: at.get(`${series.name}${i}`), slot: i - 1 });
      }
    }
    if (mode === "bid") {
      for (let i = 1; i <= RFP_SERIES.count; i += 1) {
        const url = at.get(`${RFP_SERIES.url}${i}`);
        if (url !== undefined) columns.files.push({ url, name: at.get(`${RFP_SERIES.name}${i}`), kind: at.get(`${RFP_SERIES.kind}${i}`), slot: i - 1, rfp: true });
      }
    }
    if (mode === "bid") {
      for (const name of BID_SCHEDULE) columns.schedule[name] = at.get(name);
      columns.conditions = {};
      for (const name of BID_CONDITIONS) if (at.has(name)) columns.conditions[name] = at.get(name);
    }
    if (mode === "plan") for (const name of PLAN_EXTRA) columns.extra[name] = at.get(name);
    return columns;
  }

  function first(cells, indexes) {
    for (let i = 0; i < indexes.length; i += 1) { const value = cells[indexes[i]]; if (value) return value; }
    return "";
  }

  const norm = (value) => String(value ?? "").replace(/\s+/g, "").trim();
  const dateKey = (value) => String(value || "").replace(/\D/g, "").slice(0, 8);
  // 발주계획은 업무구분을 세분해서 준다("용역"이 아니라 "기술용역"·"일반용역"). 드롭다운의
  // 네 갈래로 고를 수 있어야 하므로 접미사 일치를 허용한다.
  function typeMatches(selected, value) { if (!selected) return true; const text = String(value || ""); return text === selected || text.endsWith(selected); }

  // 조회 조건을 행마다 다시 계산하지 않도록 한 번에 펼쳐 둔다. 특히 관심 기관은 예전에
  // 행마다 norm()을 기관 수만큼 돌려 조회 1회에 수백만 번의 공백 제거를 냈다.
  //
  // 기관 판정 규칙은 예전 matchesInstitutions와 같다 — 행에 코드가 있으면 코드를 가진
  // 항목과는 코드로만 맞추고, 코드가 없는 항목과는 기관명으로 맞춘다.
  function makeCriteria({ q = "", type = "", institutions = [], from = "00000000", to = "99999999", loose = false } = {}) {
    const list = institutions.filter((inst) => inst.name || inst.code);
    const names = list.filter((inst) => inst.name).map((inst) => norm(inst.name));
    const without = list.filter((inst) => inst.name && !inst.code).map((inst) => norm(inst.name));
    // 부분일치는 두 글자 이하가 하나라도 섞이면 켜지 않는다. "한국"이 들어오면 사실상 전체
    // 조회가 되어, 조건을 넣었는데 안 넣은 것보다 더 나쁜 결과(느리고 부정확)가 된다.
    const loosely = loose && names.length > 0 && names.every((name) => name.length >= 3);
    // 검색어는 공백으로 갈라 모두 포함해야 통과한다. 예전에는 통째로 한 번 includes 해서
    // "국민연금 클라우드"처럼 서로 떨어진 낱말은 붙어 있을 때만 걸렸다.
    // "-"로 시작하는 낱말은 제외 조건이다("서버 -유지보수"). "-" 하나만 있으면 무시한다.
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return {
      terms: words.filter((word) => !word.startsWith("-")),
      excludes: words.filter((word) => word.length > 1 && word.startsWith("-")).map((word) => word.slice(1)),
      type,
      from,
      to,
      everyInstitution: list.length === 0,
      codes: new Set(list.filter((inst) => inst.code).map((inst) => String(inst.code).trim())),
      names: new Set(names),
      namesWithoutCode: new Set(without),
      // Set은 정확일치용, 배열은 부분일치용이다. 부분일치가 꺼져 있으면 빈 배열이라 루프가 0회다.
      nameList: loosely ? names : [],
      namesWithoutCodeList: loosely ? without : [],
    };
  }

  // 부분일치는 "행 기관명이 조건을 품고 있는가"만 본다("국민연금공단" ⊂ "국민연금공단 서울지역본부").
  // 반대 방향(조건이 행 이름을 품음)은 보지 않는다 — 짧은 원본 이름이 긴 조건을 끌어와 과매칭이 된다.
  // Set 조회가 먼저라 정확히 맞는 행의 비용은 예전과 같다.
  function nameHit(set, list, name) { if (set.has(name)) return true; for (let i = 0; i < list.length; i += 1) if (name.includes(list[i])) return true; return false; }

  // 값이 싼 조건부터 본다. checkDate가 false면 파일 구간이 조회 구간 안에 통째로 들어와
  // 그 파일의 모든 행이 날짜 조건을 이미 만족한다는 뜻이다(호출자가 판단한다).
  function accepts(criteria, cells, columns, checkDate) {
    if (criteria.type && !typeMatches(criteria.type, first(cells, columns.type))) return false;
    if (checkDate) { const date = dateKey(first(cells, columns.published)); if (date < criteria.from || date > criteria.to) return false; }
    if (!criteria.everyInstitution) {
      const code = first(cells, columns.code).trim();
      const name = norm(first(cells, columns.institution));
      if (!(code ? criteria.codes.has(code) || nameHit(criteria.namesWithoutCode, criteria.namesWithoutCodeList, name) : nameHit(criteria.names, criteria.nameList, name))) return false;
    }
    const excludes = criteria.excludes || [];
    if (criteria.terms.length || excludes.length) {
      const haystack = `${first(cells, columns.number)} ${first(cells, columns.institution)} ${first(cells, columns.title)}`.toLowerCase();
      for (let i = 0; i < criteria.terms.length; i += 1) if (!haystack.includes(criteria.terms[i])) return false;
      for (let i = 0; i < excludes.length; i += 1) if (haystack.includes(excludes[i])) return false;
    }
    return true;
  }

  // 빈 슬롯은 아예 건드리지 않는다. 예전에는 첨부가 없는 행에서도 슬롯 5~10개마다
  // guess()가 new URL("")로 예외를 던졌다 — 행 한 개에 예외 열 번이 1년 조회에서
  // 수백만 번이 되어 파싱보다 비쌌다.
  function filesOf(cells, columns) {
    const files = [];
    for (const column of columns.files) {
      const url = cells[column.url] || "";
      if (!/^https?:/i.test(url)) continue;
      const file = { url, name: (column.name === undefined ? "" : cells[column.name]) || guessName(url, column.slot) };
      // 제안요청정보 첨부는 출처와 문서 구분을 달고 간다. 공고 첨부에는 붙이지 않아 행이 커지지 않는다.
      if (column.rfp) { file.source = "제안요청정보"; file.kind = (column.kind === undefined ? "" : cells[column.kind]) || ""; }
      files.push(file);
    }
    return files;
  }

  function guessName(url, slot) {
    try { const params = new URL(url).searchParams; return decodeURIComponent(params.get("fileNm") || params.get("orgFileNm") || params.get("fileName") || `첨부파일 ${slot + 1}`); }
    catch { return `첨부파일 ${slot + 1}`; }
  }

  // 조건을 통과한 행만 여기까지 온다.
  function buildRow(cells, columns) {
    const row = {
      mode: columns.mode,
      announcementNumber: first(cells, columns.number),
      institution: first(cells, columns.institution),
      dminsttCd: first(cells, columns.code).trim(),
      businessType: first(cells, columns.type),
      title: first(cells, columns.title),
      publishedAt: first(cells, columns.published),
    };
    if (columns.mode !== "plan") {
      row.closeAt = first(cells, columns.close);
      // 사전공고 API에는 상세화면 링크 필드가 없고, 컬럼을 추가하기 전에 모은 본공고 파일에도
      // 없다. 빈 문자열을 20만 행에 싣지 않도록 값이 있을 때만 붙인다.
      const detail = first(cells, columns.detail);
      if (detail) row.detailUrl = detail;
      if (columns.mode === "bid") {
        const schedule = {};
        for (const name of BID_SCHEDULE) {
          const index = columns.schedule[name];
          if (index !== undefined && cells[index]) schedule[name] = cells[index];
        }
        // 예전에 수집한 CSV도 공고·마감 시각은 갖고 있어 최소 일정은 바로 표시된다.
        if (Object.keys(schedule).length) row.bidSchedule = schedule;
        const conditions = {};
        for (const name in columns.conditions) { const value = cells[columns.conditions[name]]; if (value) conditions[name] = value; }
        if (Object.keys(conditions).length) row.conditions = conditions;
      }
      row.files = filesOf(cells, columns);
      return row;
    }
    // 발주계획에는 마감일도 첨부 URL도 없다. 발주예정월과 상세 링크가 그 자리를 대신한다.
    const extra = (name) => { const index = columns.extra[name]; return index === undefined ? "" : cells[index] || ""; };
    const year = extra("orderYear"), month = extra("orderMnth");
    row.closeAt = "";
    row.orderMonth = year && month ? `${year}-${String(month).padStart(2, "0")}` : "";
    row.amount = extra("sumOrderAmt");
    row.contractMethod = extra("cntrctMthdNm");
    row.procureMethod = extra("prcrmntMethd");
    row.detailUrl = extra("orderPlanDtlUrl");
    row.hasAttachment = extra("atchFileExistnceYn") === "Y";
    row.linkedNotices = extra("bidNtceNoList");
    row.files = [];
    return row;
  }

  // 파일 하나를 읽어 조건에 맞는 행만 돌려준다. 워커와 폴백 경로가 함께 쓴다.
  function scanText(text, mode, criteria, checkDate) {
    const table = parseTable(text);
    const columns = columnsFor(table.header, mode);
    // 수집 결과가 비어 헤더도 없는 파일은 기존처럼 0건으로 취급한다.
    // 내용이 있는데 공고 식별 열이 없으면 HTML/다른 종류/손상된 파일이지 정상 0건이 아니다.
    if (table.header.length && (!columns.number.length || new Set(table.header).size !== table.header.length)) {
      throw new Error("CSV 공고번호 열이 없거나 헤더가 중복되었습니다.");
    }
    if (table.rows.some((row) => row.length > table.header.length)) throw new Error("CSV 데이터 열 수가 헤더보다 많습니다.");
    const matched = [];
    for (const cells of table.rows) if (accepts(criteria, cells, columns, checkDate)) matched.push(buildRow(cells, columns));
    return { matched, scanned: table.rows.length };
  }

  // 실시간 조회는 CSV가 아니라 공공 API의 객체 배열을 받는다. 화면 모델과 필터 규칙을
  // 두 벌로 만들지 않도록 객체의 키를 임시 헤더로 보고 위의 같은 accepts/buildRow를 쓴다.
  function scanObjects(records, mode, criteria, checkDate = true) {
    if (!Array.isArray(records) || !records.length) return { matched: [], scanned: 0 };
    const header = [...new Set(records.flatMap((record) => Object.keys(record || {})))];
    const columns = columnsFor(header, mode);
    const matched = [];
    for (const record of records) {
      const cells = header.map((name) => String(record?.[name] ?? ""));
      if (accepts(criteria, cells, columns, checkDate)) matched.push(buildRow(cells, columns));
    }
    return { matched, scanned: records.length };
  }

  async function fetchCsvText(url, init, timeoutMs = 60000) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (init?.signal?.aborted) cancel();
    else init?.signal?.addEventListener("abort", cancel, { once: true });
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("CSV 응답 대기 시간이 초과되었습니다."));
        controller.abort();
      }, timeoutMs);
    });
    const read = async () => {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (!response.ok || !response.body) throw new Error(`${url} 응답 오류 (${response.status})`);
      return new Response(response.body.pipeThrough(new DecompressionStream("gzip"), { signal: controller.signal })).text();
    };
    try { return await Promise.race([read(), timeout]); }
    finally { clearTimeout(timer); init?.signal?.removeEventListener("abort", cancel); }
  }

  // 실시간 조회로 받은 e발주 첨부파일정보 행을 공고번호별 첨부 목록으로 묶는다. 저장 CSV의
  // eorderAtchFile* 계열과 같은 규칙이다(collector/eorder-files.js): 가장 높은 차수만, 같은 URL은 한 번,
  // 제안요청서를 앞에 두고 첨부 순번 순, 최대 10개.
  function eorderFiles(items) {
    const groups = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      const number = String(item?.bidNtceNo || "").trim(), url = String(item?.eorderAtchFileUrl || "").trim();
      if (!number || !/^https?:/i.test(url)) continue;
      const ord = Number(String(item.bidNtceOrd ?? "").replace(/\D/g, "") || 0), group = groups.get(number);
      if (group && group.ord > ord) continue;
      const file = { url, name: String(item.eorderAtchFileNm || "").trim() || guessName(url, 0), source: "제안요청정보", kind: String(item.eorderDocDivNm || "").trim(), sno: Number(item.atchSno) || 0 };
      if (!group || group.ord < ord) groups.set(number, { ord, files: [file] });
      else if (!group.files.some((known) => known.url === url)) group.files.push(file);
    }
    const result = new Map();
    for (const [number, group] of groups) {
      result.set(number, group.files
        .sort((a, b) => (b.kind === "제안요청서") - (a.kind === "제안요청서") || a.sno - b.sno)
        .slice(0, RFP_SERIES.count)
        .map(({ sno, ...file }) => file));
    }
    return result;
  }

  scope.GongRows = { eorderFiles, parseTable, columnsFor, first, makeCriteria, accepts, buildRow, scanText, scanObjects, fetchCsvText, norm, dateKey, typeMatches };
})(typeof self === "undefined" ? globalThis : self);

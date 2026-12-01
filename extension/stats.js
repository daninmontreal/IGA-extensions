"use strict";
/*
 * IGA 订场助手 — 支出统计 (stats.js)
 * ==================================
 * Monthly spending stats for the panel: court bookings + private
 * lessons, computed entirely in the page from the logged-in user's own
 * account data. READ-ONLY: only GET requests, no CSRF token needed,
 * nothing is written back to the platform.
 *
 * Data sources (same origin, the page's own session):
 *   1. GET /org/2904/client/bookings  -> JSON array of booking records
 *      (non-cancelled, roughly the last 4-5 months). Used for:
 *        - the private-lesson set (is_private_lesson == 1, by invoice_no)
 *        - coach fees: external_private_lesson_invoice (an invoice from
 *          a SECOND organization, Tennis Montréal / org 30), deduped by
 *          invoice_no — two booking records can share one external
 *          invoice (a 2-hour lesson).
 *   2. GET /org/2904/client/invoices  -> an XLSX export of every Stade
 *      IGA invoice (no JSON variant exists). Parsed by the minimal
 *      XLSX reader below: ZIP via the central directory, entries
 *      inflated with DecompressionStream('deflate-raw'), XML read with
 *      DOMParser. No external libraries.
 *
 * 口径 (matches the hand-verified tally of 2026-11-01):
 *   - Session date: parsed from the invoice_items French text
 *     ("@ 24 octobre 2026 ..."); falls back to the invoice's
 *     created_at when the text has no date.
 *   - paid_amount is NET of refunds (platform semantics). An invoice
 *     with paid_amount < total is a cancelled/refunded booking and is
 *     excluded from BOTH counts and money.
 *   - A Stade invoice is a private lesson when its invoice_no is in
 *     the bookings lesson set OR its items text contains 'Entraineur'
 *     (covers lessons older than the bookings window).
 *   - Coach fees: external invoice total, attributed to the booking's
 *     session month (start converted to America/Toronto). An external
 *     invoice flagged are_all_items_cancelled counts as 0 — known
 *     approximation: Tennis Montréal invoice #4183 (total 44) was in
 *     fact refunded down to a net 4.00 $ (verified from its PDF), so
 *     lesson totals can be a few dollars low. See the panel caveat.
 *   - Private-lesson $ = lesson Stade paid_amount + coach fees.
 *     Counts are paid-in-full Stade invoices (a 2-hour lesson billed
 *     on one invoice counts once).
 *
 * The pure functions (ZIP/XLSX parsing + aggregation) are
 * environment-agnostic and exported for the Node test harness
 * (extension-stats-test/); only fetchSpendingData touches the network.
 */

(function () {
  const STATS_ORG = 2904;
  const STATS_TZ = "America/Toronto";

  const FRENCH_MONTHS = {
    "janvier": 1, "février": 2, "mars": 3, "avril": 4, "mai": 5,
    "juin": 6, "juillet": 7, "août": 8, "septembre": 9, "octobre": 10,
    "novembre": 11, "décembre": 12,
  };
  const SESSION_DATE_RE =
    /(\d{1,2}) (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) (202\d)/;

  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

  function toNum(v) {
    if (v === null || v === undefined || v === "") return 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  // Invoice numbers arrive as numbers (JSON / XLSX numeric cells) or
  // digit strings depending on the source; normalize for Set lookups.
  function normInvNo(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return String(Math.trunc(v));
    const s = String(v).trim();
    return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
  }

  // ---------- ZIP reader (central directory) ----------
  async function inflateRaw(data) {
    if (typeof DecompressionStream !== "undefined") {
      const ds = new DecompressionStream("deflate-raw");
      const stream = new Blob([data]).stream().pipeThrough(ds);
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof require === "function") { // Node test harness fallback
      const zlib = require("node:zlib");
      return new Uint8Array(zlib.inflateRawSync(Buffer.from(data)));
    }
    throw new Error("无法解压 XLSX (DecompressionStream 不可用)");
  }

  async function unzipEntries(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // End Of Central Directory: scan backwards for signature 0x06054b50.
    let eocd = -1;
    const scanFrom = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= scanFrom; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("不是有效的 XLSX/ZIP 文件 (找不到中央目录)");
    const total = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true); // central directory offset
    const decoder = new TextDecoder("utf-8");
    const out = new Map();
    for (let n = 0; n < total; n++) {
      if (view.getUint32(p, true) !== 0x02014b50) {
        throw new Error("ZIP 中央目录损坏");
      }
      const method = view.getUint16(p + 10, true);
      const compSize = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commentLen = view.getUint16(p + 32, true);
      const localOff = view.getUint32(p + 42, true);
      const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      if (compSize === 0xffffffff || localOff === 0xffffffff) {
        throw new Error("不支持 ZIP64 格式的导出文件");
      }
      // Local header: data starts after its own name/extra fields.
      if (view.getUint32(localOff, true) !== 0x04034b50) {
        throw new Error("ZIP 本地文件头损坏: " + name);
      }
      const lNameLen = view.getUint16(localOff + 26, true);
      const lExtraLen = view.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) out.set(name, new Uint8Array(raw));
      else if (method === 8) out.set(name, await inflateRaw(raw));
      else throw new Error("不支持的 ZIP 压缩方式: " + method);
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  // ---------- XLSX -> invoice rows ----------
  function parseXmlText(text) {
    if (typeof DOMParser === "undefined") {
      throw new Error("XML 解析器不可用 (DOMParser)");
    }
    const doc = new DOMParser().parseFromString(text, "text/xml");
    if (doc && typeof doc.getElementsByTagName === "function" &&
        doc.getElementsByTagName("parsererror").length) {
      throw new Error("XLSX 内部 XML 解析失败");
    }
    return doc;
  }

  function colLetters(ref) {
    const m = /^([A-Z]+)\d+$/.exec(ref || "");
    return m ? m[1] : null;
  }

  function cellValue(cell, shared) {
    const t = cell.getAttribute("t");
    if (t === "inlineStr") {
      const is = cell.getElementsByTagName("is")[0];
      return is ? is.textContent : "";
    }
    const v = cell.getElementsByTagName("v")[0];
    if (!v) return null;
    const raw = v.textContent;
    if (t === "s") {
      const idx = parseInt(raw, 10);
      return Number.isNaN(idx) || shared[idx] === undefined ? "" : shared[idx];
    }
    if (t === "str" || t === "e" || t === "b") return raw;
    const num = Number(raw);
    return Number.isNaN(num) ? raw : num;
  }

  function rowsFromSheetXml(sharedText, sheetText) {
    const shared = [];
    if (sharedText) {
      const sdoc = parseXmlText(sharedText);
      const sis = sdoc.getElementsByTagName("si");
      for (let i = 0; i < sis.length; i++) shared.push(sis[i].textContent);
    }
    const doc = parseXmlText(sheetText);
    const rowEls = doc.getElementsByTagName("row");
    const grid = [];
    for (let i = 0; i < rowEls.length; i++) {
      const cells = rowEls[i].getElementsByTagName("c");
      const byCol = {};
      let nextCol = 0;
      for (let j = 0; j < cells.length; j++) {
        let col = colLetters(cells[j].getAttribute("r"));
        if (!col) { // no ref: fall back to positional column letters
          col = "";
          let k = nextCol;
          do { col = String.fromCharCode(65 + (k % 26)) + col; k = Math.floor(k / 26) - 1; } while (k >= 0);
        }
        nextCol++;
        byCol[col] = cellValue(cells[j], shared);
      }
      grid.push(byCol);
    }
    if (!grid.length) return [];
    // First row = column headers (invoice_no, created_at, ...).
    const headers = {};
    for (const col of Object.keys(grid[0])) {
      const name = String(grid[0][col] === null ? "" : grid[0][col]).trim();
      if (name) headers[col] = name;
    }
    const rows = [];
    for (let i = 1; i < grid.length; i++) {
      const rec = {};
      for (const col of Object.keys(headers)) {
        rec[headers[col]] = grid[i][col] === undefined ? null : grid[i][col];
      }
      if (rec.invoice_no === null || rec.invoice_no === undefined ||
          String(rec.invoice_no).trim() === "") continue;
      rec.total = toNum(rec.total);
      rec.paid_amount = toNum(rec.paid_amount);
      rec.balance = toNum(rec.balance);
      rec.invoice_items = rec.invoice_items === null || rec.invoice_items === undefined
        ? "" : String(rec.invoice_items);
      rows.push(rec);
    }
    return rows;
  }

  async function rowsFromXlsx(bytes) {
    const entries = await unzipEntries(bytes);
    let sheetName = null;
    for (const name of entries.keys()) {
      if (name === "xl/worksheets/sheet1.xml") { sheetName = name; break; }
    }
    if (!sheetName) {
      const sheets = [...entries.keys()]
        .filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort();
      sheetName = sheets[0] || null;
    }
    if (!sheetName) throw new Error("XLSX 里找不到工作表");
    const decoder = new TextDecoder("utf-8");
    const sharedBytes = entries.get("xl/sharedStrings.xml");
    const sharedText = sharedBytes ? decoder.decode(sharedBytes) : null;
    return rowsFromSheetXml(sharedText, decoder.decode(entries.get(sheetName)));
  }

  // ---------- dates ----------
  // Excel serial (days since 1899-12-30) -> UTC {year, month}.
  function excelSerialYearMonth(serial) {
    const ms = Math.round((serial - 25569) * 86400000);
    const d = new Date(ms);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
  }

  function createdYearMonth(raw) {
    if (raw === null || raw === undefined || raw === "") return null;
    if (typeof raw === "number") return excelSerialYearMonth(raw);
    const s = String(raw);
    const m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return { year: Number(m[1]), month: Number(m[2]) };
    const t = Date.parse(s);
    if (!Number.isNaN(t)) {
      const d = new Date(t);
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
    }
    return null;
  }

  // Session year/month: French date in the item text, else created_at.
  function sessionYearMonth(itemsText, createdRaw) {
    const m = SESSION_DATE_RE.exec(itemsText || "");
    if (m) return { year: Number(m[3]), month: FRENCH_MONTHS[m[2]] };
    return createdYearMonth(createdRaw);
  }

  const torontoFmt = (typeof Intl !== "undefined" && Intl.DateTimeFormat)
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: STATS_TZ, year: "numeric", month: "numeric",
      })
    : null;

  function torontoYearMonth(isoStart) {
    if (!isoStart || !torontoFmt) return null;
    const norm = String(isoStart).replace(/(\.\d{3})\d+/, "$1");
    const t = Date.parse(norm);
    if (Number.isNaN(t)) return null;
    const parts = torontoFmt.formatToParts(new Date(t));
    let year = null, month = null;
    for (const p of parts) {
      if (p.type === "year") year = Number(p.value);
      if (p.type === "month") month = Number(p.value);
    }
    return year && month ? { year: year, month: month } : null;
  }

  // ---------- aggregation ----------
  function aggregate(invoiceRows, bookings, year) {
    const lessonSet = new Set();
    for (const b of bookings || []) {
      if (Number(b && b.is_private_lesson) === 1) lessonSet.add(normInvNo(b.invoice_no));
    }
    const byMonth = new Map();
    function slot(month) {
      if (!byMonth.has(month)) {
        byMonth.set(month, {
          month: month, courtCount: 0, courtTotal: 0,
          lessonCount: 0, lessonCourtTotal: 0, coachTotal: 0,
        });
      }
      return byMonth.get(month);
    }
    for (const row of invoiceRows || []) {
      const total = toNum(row.total);
      const paid = toNum(row.paid_amount);
      if (!(total > 0)) continue; // not a billable session (e.g. the 0 $ membership row)
      if (paid < total - 1e-9) continue; // cancelled / refunded: excluded entirely
      const ym = sessionYearMonth(row.invoice_items, row.created_at);
      if (!ym || ym.year !== year) continue;
      const isLesson = lessonSet.has(normInvNo(row.invoice_no)) ||
        String(row.invoice_items || "").includes("Entraineur");
      const a = slot(ym.month);
      if (isLesson) { a.lessonCount += 1; a.lessonCourtTotal += paid; }
      else { a.courtCount += 1; a.courtTotal += paid; }
    }
    const seenExt = new Set();
    for (const b of bookings || []) {
      const e = b && b.external_private_lesson_invoice;
      if (!e) continue;
      const key = normInvNo(e.invoice_no);
      if (!key || seenExt.has(key)) continue; // 2-hour lesson: one invoice, two records
      seenExt.add(key);
      if (e.are_all_items_cancelled) continue; // counts as 0 (see header note)
      const ym = torontoYearMonth(b.start);
      if (!ym || ym.year !== year) continue;
      slot(ym.month).coachTotal += toNum(e.total);
    }
    const months = [...byMonth.values()]
      .filter((a) => a.courtCount || a.lessonCount || a.courtTotal ||
                     a.lessonCourtTotal || a.coachTotal)
      .sort((x, y) => x.month - y.month)
      .map((a) => ({
        month: a.month,
        courtCount: a.courtCount,
        courtTotal: round2(a.courtTotal),
        lessonCount: a.lessonCount,
        lessonCourtTotal: round2(a.lessonCourtTotal),
        coachTotal: round2(a.coachTotal),
        lessonTotal: round2(a.lessonCourtTotal + a.coachTotal),
        total: round2(a.courtTotal + a.lessonCourtTotal + a.coachTotal),
      }));
    const totals = {
      courtCount: 0, courtTotal: 0, lessonCount: 0,
      lessonCourtTotal: 0, coachTotal: 0, lessonTotal: 0, grandTotal: 0,
    };
    for (const m of months) {
      totals.courtCount += m.courtCount;
      totals.courtTotal = round2(totals.courtTotal + m.courtTotal);
      totals.lessonCount += m.lessonCount;
      totals.lessonCourtTotal = round2(totals.lessonCourtTotal + m.lessonCourtTotal);
      totals.coachTotal = round2(totals.coachTotal + m.coachTotal);
      totals.lessonTotal = round2(totals.lessonTotal + m.lessonTotal);
      totals.grandTotal = round2(totals.grandTotal + m.total);
    }
    return { year: year, months: months, totals: totals };
  }

  // Years present in the data (for the year <select>), newest first.
  function availableYears(invoiceRows, bookings) {
    const years = new Set();
    for (const row of invoiceRows || []) {
      if (!(toNum(row.total) > 0)) continue;
      const ym = sessionYearMonth(row.invoice_items, row.created_at);
      if (ym) years.add(ym.year);
    }
    for (const b of bookings || []) {
      if (b && b.external_private_lesson_invoice) {
        const ym = torontoYearMonth(b.start);
        if (ym) years.add(ym.year);
      }
    }
    return [...years].sort((a, b) => b - a);
  }

  // ---------- fetching (browser wiring) ----------
  async function fetchSpendingData(fetchImpl) {
    const f = fetchImpl ||
      (typeof fetch !== "undefined" ? (u, o) => fetch(u, o) : null);
    if (!f) throw new Error("fetch 不可用");
    const bRes = await f("/org/" + STATS_ORG + "/client/bookings", {
      credentials: "same-origin",
      headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" },
    });
    if (!bRes.ok) {
      const err = new Error("预订记录读取失败: HTTP " + bRes.status);
      err.status = bRes.status;
      throw err;
    }
    let bookings;
    try {
      bookings = await bRes.json();
    } catch (e) {
      const err = new Error("预订记录不是 JSON (可能未登录)");
      err.status = 401;
      throw err;
    }
    if (!Array.isArray(bookings)) {
      const err = new Error("预订记录格式不对 (可能未登录)");
      err.status = 401;
      throw err;
    }
    const iRes = await f("/org/" + STATS_ORG + "/client/invoices", {
      credentials: "same-origin",
    });
    if (!iRes.ok) {
      const err = new Error("发票导出读取失败: HTTP " + iRes.status);
      err.status = iRes.status;
      throw err;
    }
    const buf = await iRes.arrayBuffer();
    const rows = await rowsFromXlsx(new Uint8Array(buf));
    return { rows: rows, bookings: bookings };
  }

  const IgaStats = {
    aggregate: aggregate,
    availableYears: availableYears,
    fetchSpendingData: fetchSpendingData,
    rowsFromXlsx: rowsFromXlsx,
    rowsFromSheetXml: rowsFromSheetXml,
    unzipEntries: unzipEntries,
    sessionYearMonth: sessionYearMonth,
    excelSerialYearMonth: excelSerialYearMonth,
    torontoYearMonth: torontoYearMonth,
    FRENCH_MONTHS: FRENCH_MONTHS,
    ORG: STATS_ORG,
  };

  if (typeof globalThis !== "undefined") globalThis.IgaStats = IgaStats;
  if (typeof module !== "undefined" && module.exports) module.exports = IgaStats;
})();


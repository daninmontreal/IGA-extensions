// ==UserScript==
// @name         IGA 订场助手 (IGA Booking Assistant)
// @namespace    https://github.com/daninmontreal/TennisIGAExtension
// @version      1.2.1
// @description  Stade IGA 订场助手: 在 Activity Messenger 页面内轮询抢场、占场、设置球员, 付款交回平台结算页完成。Booking helper for Stade IGA courts on Activity Messenger.
// @match        https://activitymessenger.com/org/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addStyle
// @noframes
// ==/UserScript==

/*
 * Userscript port of the IGA Booking Assistant Chrome extension
 * (booking logic v1.2.0; userscript build 1.2.1).
 * Same booking logic, three adaptations (search "PORT:"):
 *   storage -> GM storage; toolbar icon -> floating button;
 *   panel.css -> GM_addStyle below.
 * The panel never handles login or payment: log in on the site itself,
 * and pay on the platform's own checkout page.
 */
(function igaAddStyle(css) {
  try {
    if (typeof GM_addStyle === "function") { GM_addStyle(css); return; }
  } catch (e) { /* fall through to the <style> fallback */ }
  var st = document.createElement("style");
  st.textContent = css;
  (document.head || document.documentElement).appendChild(st);
})("/* IGA \u8ba2\u573a\u52a9\u624b \u2014 injected panel styles.\n   Every selector is scoped under #iga-panel-root so the host page's\n   styles are never affected. */\n\n#iga-panel-root {\n  position: fixed;\n  top: 12px;\n  right: 12px;\n  z-index: 2147483647;\n  width: 360px;\n  max-width: calc(100vw - 24px);\n  font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\n  color: #1a1a1a;\n}\n\n#iga-panel-root.iga-hidden,\n#iga-panel-root .iga-hidden {\n  display: none !important;\n}\n\n#iga-panel-root * {\n  box-sizing: border-box;\n}\n\n#iga-panel-root .iga-card {\n  background: #ffffff;\n  border-radius: 12px;\n  box-shadow: 0 10px 34px rgba(0, 0, 0, 0.30);\n  border: 1px solid rgba(0, 0, 0, 0.08);\n  padding: 14px 16px 12px;\n  max-height: calc(100vh - 24px);\n  overflow-y: auto;\n  font-size: 14px;\n  line-height: 1.45;\n}\n\n#iga-panel-root .iga-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  margin-bottom: 8px;\n}\n\n#iga-panel-root .iga-title {\n  font-size: 16px;\n  font-weight: 700;\n}\n\n#iga-panel-root .iga-mini-btn {\n  background: #f1f3f4;\n  border: 1px solid #dadce0;\n  border-radius: 6px;\n  color: #1a1a1a;\n  cursor: pointer;\n  font-size: 12px;\n  padding: 2px 8px;\n  margin-left: 6px;\n}\n\n#iga-panel-root .iga-mini-btn:hover {\n  background: #e8eaed;\n}\n\n#iga-panel-root .iga-login {\n  font-size: 13px;\n  padding: 6px 8px;\n  border-radius: 6px;\n  background: #f6f8fa;\n  margin-bottom: 10px;\n}\n\n#iga-panel-root .iga-login-ok {\n  background: #e8f7ee;\n  color: #137333;\n}\n\n#iga-panel-root .iga-login-bad {\n  background: #fce8e9;\n  color: #a50e0e;\n}\n\n#iga-panel-root .iga-handoff {\n  background: #e8f7ee;\n  border: 1px solid #34a853;\n  border-radius: 8px;\n  padding: 10px 12px;\n  margin-bottom: 10px;\n  font-size: 13px;\n}\n\n#iga-panel-root .iga-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  margin-bottom: 8px;\n}\n\n#iga-panel-root .iga-row > label {\n  flex: 0 0 86px;\n  font-size: 13px;\n  color: #3c4043;\n}\n\n#iga-panel-root .iga-row input[type=\"date\"],\n#iga-panel-root .iga-row input[type=\"number\"],\n#iga-panel-root .iga-row select {\n  flex: 1;\n  min-width: 0;\n  padding: 5px 6px;\n  border: 1px solid #dadce0;\n  border-radius: 6px;\n  font-size: 13px;\n  background: #fff;\n  color: #1a1a1a;\n}\n\n#iga-panel-root .iga-row-2col {\n  gap: 12px;\n}\n\n#iga-panel-root .iga-row-2col > span {\n  flex: 1;\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n#iga-panel-root .iga-row-2col label {\n  font-size: 13px;\n  color: #3c4043;\n  white-space: nowrap;\n}\n\n#iga-panel-root .iga-row-2col input[type=\"time\"],\n#iga-panel-root .iga-row-2col select {\n  flex: 1;\n  min-width: 0;\n  padding: 5px 6px;\n  border: 1px solid #dadce0;\n  border-radius: 6px;\n  font-size: 13px;\n  background: #fff;\n  color: #1a1a1a;\n}\n\n#iga-panel-root .iga-static {\n  font-weight: 600;\n}\n\n#iga-panel-root .iga-j2-wrap {\n  flex: 1;\n  display: flex;\n  gap: 6px;\n  min-width: 0;\n}\n\n#iga-panel-root .iga-j2-wrap select {\n  flex: 1;\n  min-width: 0;\n}\n\n#iga-panel-root .iga-clock {\n  text-align: center;\n  font-size: 36px;\n  font-weight: 700;\n  letter-spacing: 2px;\n  font-variant-numeric: tabular-nums;\n  margin: 8px 0 10px;\n}\n\n#iga-panel-root .iga-start-btn {\n  display: block;\n  width: 100%;\n  padding: 12px;\n  font-size: 17px;\n  font-weight: 700;\n  color: #fff;\n  background: #2e9e4f;\n  border: none;\n  border-radius: 8px;\n  cursor: pointer;\n}\n\n#iga-panel-root .iga-start-btn:disabled {\n  background: #9e9e9e;\n  cursor: default;\n}\n\n#iga-panel-root .iga-stop-btn {\n  display: block;\n  width: 100%;\n  padding: 10px;\n  margin-top: 8px;\n  font-size: 15px;\n  font-weight: 700;\n  color: #fff;\n  background: #d93025;\n  border: none;\n  border-radius: 8px;\n  cursor: pointer;\n}\n\n#iga-panel-root .iga-adv {\n  margin: 6px 0;\n  font-size: 13px;\n}\n\n#iga-panel-root .iga-adv summary {\n  cursor: pointer;\n  color: #3c4043;\n}\n\n#iga-panel-root .iga-status {\n  margin: 8px 0 6px;\n  font-size: 13px;\n  font-weight: 600;\n  min-height: 18px;\n}\n\n#iga-panel-root .iga-status-ok { color: #137333; }\n#iga-panel-root .iga-status-warn { color: #b06000; }\n#iga-panel-root .iga-status-bad { color: #a50e0e; }\n\n#iga-panel-root .iga-log {\n  background: #f6f8fa;\n  border: 1px solid #e8eaed;\n  border-radius: 8px;\n  height: 150px;\n  overflow-y: auto;\n  padding: 8px 10px;\n  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;\n  font-size: 11px;\n  line-height: 1.5;\n  white-space: pre-wrap;\n  word-break: break-word;\n}\n\n/* ---------- spending stats ---------- */\n\n#iga-panel-root .iga-stats-btn {\n  display: block;\n  width: 100%;\n  margin-top: 10px;\n  padding: 9px;\n  font-size: 14px;\n  font-weight: 600;\n  color: #17456e;\n  background: #eef4fb;\n  border: 1px solid #c7d7e8;\n  border-radius: 8px;\n  cursor: pointer;\n}\n\n#iga-panel-root .iga-stats-btn:hover {\n  background: #e0ecf8;\n}\n\n#iga-panel-root .iga-stats {\n  margin-top: 8px;\n}\n\n#iga-panel-root .iga-stats-controls {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  margin-bottom: 6px;\n}\n\n#iga-panel-root .iga-stats-controls label {\n  font-size: 13px;\n  color: #3c4043;\n}\n\n#iga-panel-root .iga-stats-controls select {\n  padding: 4px 6px;\n  border: 1px solid #dadce0;\n  border-radius: 6px;\n  font-size: 13px;\n  background: #fff;\n  color: #1a1a1a;\n}\n\n#iga-panel-root .iga-stats-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 12.5px;\n  font-variant-numeric: tabular-nums;\n}\n\n#iga-panel-root .iga-stats-table th,\n#iga-panel-root .iga-stats-table td {\n  padding: 4px 6px;\n  text-align: right;\n  white-space: nowrap;\n}\n\n#iga-panel-root .iga-stats-table th:first-child,\n#iga-panel-root .iga-stats-table td:first-child {\n  text-align: left;\n  padding-left: 2px;\n}\n\n#iga-panel-root .iga-stats-table th {\n  background: #f1f3f4;\n  border-bottom: 1px solid #dadce0;\n  font-weight: 600;\n  color: #3c4043;\n}\n\n#iga-panel-root .iga-stats-table td {\n  border-bottom: 1px solid #eef1f3;\n}\n\n#iga-panel-root .iga-stats-table .iga-stats-total-row td {\n  font-weight: 700;\n  border-top: 2px solid #9aa0a6;\n  border-bottom: none;\n}\n\n#iga-panel-root .iga-stats-msg {\n  font-size: 13px;\n  color: #3c4043;\n  padding: 6px 2px;\n}\n\n#iga-panel-root .iga-stats-msg-bad {\n  color: #a50e0e;\n}\n\n#iga-panel-root .iga-stats-caveat {\n  font-size: 11px;\n  color: #80868b;\n  line-height: 1.5;\n  margin-top: 6px;\n}\n\n/* PORT: floating launcher button (replaces the toolbar icon). */\n#iga-launcher {\n  position: fixed;\n  right: 12px;\n  bottom: 12px;\n  z-index: 2147483646;\n  padding: 10px 16px;\n  font-size: 15px;\n  font-weight: 700;\n  color: #fff;\n  background: #2e9e4f;\n  border: none;\n  border-radius: 999px;\n  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.30);\n  cursor: pointer;\n  font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\n}\n");

/* ================= api.js ================= */
"use strict";
/*
 * IGA 订场助手 — API 层 (api.js)
 * ================================
 * Faithful JavaScript port of the proven request sequence in
 * app/booking_core.py (itself ported from racer.py), adapted for running
 * INSIDE the activitymessenger.com page as a content script:
 *
 *   - Same-origin fetch; the site's real login session (cookies) is used
 *     automatically. This file NEVER handles login, email, codes or
 *     passwords — the user logs into the website themselves.
 *   - Every POST/DELETE carries X-CSRF-TOKEN from the page's
 *     <meta name="csrf-token">. On HTTP 419 the token is refreshed
 *     (re-fetch page HTML, re-parse) and the request retried ONCE —
 *     mirroring booking_core.refresh_csrf().
 *   - Flow (identical order to booking_core.book()):
 *       connected check -> refresh CSRF -> create cart -> acquire
 *       (poll availability ~1s -> hold, retrying) -> read cart ->
 *       verify total -> set players (Joueur 1 = account holder,
 *       Joueur 2 = selected member).
 *   - NO payment endpoints are called, ever. On success the cart is
 *     left in place (same browser session) and the caller navigates to
 *     the platform's own package/checkout page so the user pays there.
 *     On any failure the cart is deleted and nothing is charged.
 *
 * Guardrails (from booking_core, do not weaken):
 *   - package 2452 ONLY; events with any other extendedProps.package_id
 *     (e.g. the 'Bloc 20h30' product) are skipped.
 *   - Total is read from the server and must be > 0 and <= maxTotal cap.
 *   - Run bounds: MAX_SECONDS = 300, MAX_HOLD_ATTEMPTS = 20.
 *   - Two players are always sent together; an account with no other
 *     members fails cleanly instead of submitting a single player.
 *
 * The transport is injected via env so the exact same functions can be
 * exercised outside the browser (Node test harness):
 *   env = {
 *     fetch(url, opts) -> Promise<Response>,   // required
 *     baseUrl: "",                             // "" = same origin
 *     getToken() -> string|null,               // e.g. read DOM meta tag
 *     refreshToken() -> Promise<string>,       // re-fetch page, parse meta
 *     log(line),                               // optional
 *     sleep(ms) -> Promise,                    // optional
 *   }
 */

const IGA_ORG = 2904;
const IGA_PACKAGE_ID = 2452; // 普通价室内 60 分钟套餐; 绝不是 Bloc 20h30
const IGA_MAX_SECONDS = 300; // 持续轮询上限: 5 分钟
const IGA_MAX_HOLD_ATTEMPTS = 20; // 占场 POST 失败上限
const IGA_TZ_NAME = "America/Toronto";
const IGA_PACKAGE_PAGE = "/org/" + IGA_ORG + "/package/" + IGA_PACKAGE_ID;

class Fail extends Error {}
class Stopped extends Error {}
class Exhausted extends Error {}

function _pad2(n) { return String(n).padStart(2, "0"); }

function _addDays(ymd, n) {
  const parts = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + n));
  return dt.toISOString().slice(0, 10);
}

function createApi(env) {
  if (!env || typeof env.fetch !== "function") {
    throw new Error("createApi: env.fetch is required");
  }
  const baseUrl = env.baseUrl || "";
  const sleep = env.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  const api = {
    ucid: null,
    cartCreatedAt: null, // Date.now() ms
    heldCourtId: null,
    courtNames: {}, // court_id -> 场地名 (如 Intérieur 11)
    _token: null,
  };

  function log(msg) {
    const d = new Date();
    const line = "[" + _pad2(d.getHours()) + ":" + _pad2(d.getMinutes()) +
      ":" + _pad2(d.getSeconds()) + "] " + msg;
    if (typeof env.log === "function") env.log(line);
  }
  api.log = log;

  // ---------- 基础请求 (含 CSRF 处理) ----------
  async function refreshCsrf() {
    if (typeof env.refreshToken !== "function") {
      throw new Fail("无法取得 CSRF token (没有 refreshToken 通道)");
    }
    api._token = await env.refreshToken();
    if (!api._token) throw new Fail("无法从页面取得 CSRF token");
    return api._token;
  }
  api.refreshCsrf = refreshCsrf;

  async function request(method, path, body, retried) {
    const headers = {
      "Accept": "application/json",
      "X-Requested-With": "XMLHttpRequest",
    };
    const opts = { method: method, headers: headers, credentials: "same-origin" };
    if (method !== "GET") {
      let tok = api._token || (typeof env.getToken === "function" ? env.getToken() : null);
      if (!tok) tok = await refreshCsrf();
      headers["X-CSRF-TOKEN"] = tok;
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(body);
      }
    }
    const res = await env.fetch(baseUrl + path, opts);
    if (res.status === 419 && method !== "GET" && !retried) {
      // Laravel: page expired — token stale. Refresh once, retry once
      // (mirrors booking_core.refresh_csrf usage in the Python flow).
      api._token = null;
      await refreshCsrf();
      return request(method, path, body, true);
    }
    return res;
  }

  async function bodyText(res) {
    try { return await res.text(); } catch (e) { return ""; }
  }

  async function jsonOrFail(res, what) {
    const text = await bodyText(res);
    if (res.status !== 200) {
      throw new Fail(what + "失败: HTTP " + res.status + " " + text.slice(0, 300));
    }
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Fail(what + "失败: 响应不是 JSON: " + text.slice(0, 200));
    }
  }

  // ---------- 登录状态 (只读检查, 插件从不执行登录) ----------
  async function connected() {
    const res = await request("GET", "/org/" + IGA_ORG + "/client/connected");
    if (res.status !== 200) {
      throw new Fail("未登录或会话失效 (HTTP " + res.status + "), 请先在本页登录");
    }
    const me = await jsonOrFail(res, "检查登录状态");
    const inner = me.client || me.data || {};
    const name = inner.name || me.name || inner.email || me.email || "";
    if (name) log("会话有效, 已登录: " + name);
    return name;
  }
  api.connected = connected;

  // ---------- 可用场次 ----------
  function courtIds(ev) {
    // 每个 availability rule 取最后一个场地 id (最后一块 = 竞争最小)
    const ids = [];
    const rules = (ev.extendedProps || {}).availability || [];
    for (const rule of rules) {
      const locs = rule.location_ids || [];
      if (locs.length) ids.push(locs[locs.length - 1]);
    }
    return ids;
  }

  function allCourtIds(ev) {
    const ids = [];
    const rules = (ev.extendedProps || {}).availability || [];
    for (const rule of rules) {
      for (const lid of rule.location_ids || []) {
        if (!ids.includes(lid)) ids.push(lid);
      }
    }
    return ids;
  }

  function rememberCourtNames(ev) {
    const rules = (ev.extendedProps || {}).availability || [];
    for (const rule of rules) {
      const locs = rule.locations || [];
      for (const loc of locs) {
        if (loc && typeof loc === "object" && loc.id && loc.name) {
          api.courtNames[loc.id] = loc.name;
        }
      }
      const ids = rule.location_ids || [];
      ids.forEach((lid, i) => {
        if (!(lid in api.courtNames) && i < locs.length &&
            locs[i] && typeof locs[i] === "object" && locs[i].name) {
          api.courtNames[lid] = locs[i].name;
        }
      });
    }
  }

  async function pollOnce(targetDate, targetTime) {
    // 查一次可用场次; 命中目标时段返回事件对象, 否则 null
    const want = targetDate + "T" + targetTime + ":00";
    const endDate = _addDays(targetDate, 1);
    const url = "/org/" + IGA_ORG + "/package/" + IGA_PACKAGE_ID +
      "/availability?start=" + targetDate + "&end=" + endDate + "&duration=60";
    const res = await request("GET", url);
    if (res.status !== 200) {
      log("查场次: HTTP " + res.status);
      return null;
    }
    const events = await jsonOrFail(res, "查场次");
    if (!Array.isArray(events)) return null;
    for (const ev of events) {
      if (!String(ev.start || "").startsWith(want)) continue;
      const pid = (ev.extendedProps || {}).package_id;
      const pidNum = pid === undefined ? IGA_PACKAGE_ID : Number(pid);
      if (pidNum !== IGA_PACKAGE_ID) continue; // 绝不碰其他产品 (Bloc 20h30)
      if (!courtIds(ev).length) continue; // 只有空壳事件 (还没放场)
      rememberCourtNames(ev);
      return ev;
    }
    return null;
  }
  api.pollOnce = pollOnce;

  function synthEv(start, courtId) {
    return {
      start: start,
      extendedProps: {
        package_id: IGA_PACKAGE_ID,
        booking_duration: 60,
        availability: [{ location_ids: [courtId] }],
      },
    };
  }

  // ---------- 购物车 ----------
  async function createCart() {
    const t0 = Date.now();
    const res = await request("POST", "/org/" + IGA_ORG + "/cart", {});
    const data = await jsonOrFail(res, "建购物车");
    api.ucid = data.ucid;
    api.cartCreatedAt = Date.now();
    log("购物车已建好 (" + (Date.now() - t0) + "ms)");
    return api.ucid;
  }
  api.createCart = createCart;

  async function hold(ev) {
    const locs = courtIds(ev);
    if (!locs.length) throw new Fail("场次里没有场地");
    const courtId = locs[locs.length - 1];
    const t0 = Date.now();
    const res = await request("POST", "/org/" + IGA_ORG + "/cart/package", {
      package_id: IGA_PACKAGE_ID,
      start: ev.start,
      duration: (ev.extendedProps || {}).booking_duration || 60,
      rule_location_ids: locs,
      ucid: api.ucid,
      user_timezone: IGA_TZ_NAME,
    });
    const ms = Date.now() - t0;
    if (res.status !== 200) {
      const text = await bodyText(res);
      throw new Fail("占场失败: HTTP " + res.status + " " + text.slice(0, 300) +
        " (" + ms + "ms)");
    }
    api.heldCourtId = courtId;
    log("占场成功: " + (api.courtNames[courtId] || courtId) + " (" + ms + "ms)");
    return courtId;
  }
  api.hold = hold;

  async function readCart() {
    const res = await request("GET", "/org/" + IGA_ORG + "/cart");
    const data = await jsonOrFail(res, "读购物车");
    return [data, data.invoice || data];
  }
  api.readCart = readCart;

  function checkTotal(inv, maxTotal) {
    // 金额护栏 (上限版): 读服务器实际总价; 读不到 / <= 0 / 超上限 -> 中止
    const total = parseFloat(inv ? inv.total : undefined);
    if (Number.isNaN(total)) {
      throw new Fail("护栏: 购物车总价读不出来: " + String(inv && inv.total) + " — 中止");
    }
    if (total <= 0) throw new Fail("护栏: 购物车总价异常 (" + total + ") — 中止");
    if (total > maxTotal) {
      throw new Fail("护栏: 总价 " + total.toFixed(2) + " $ 超过上限 " +
        Number(maxTotal).toFixed(2) + " $ — 中止");
    }
    log("总价 " + total.toFixed(2) + " $, 在上限 " + Number(maxTotal).toFixed(2) + " $ 以内");
    return total;
  }
  api.checkTotal = checkTotal;

  async function deleteCart() {
    if (!api.ucid) return;
    try {
      await request("DELETE", "/org/" + IGA_ORG + "/cart");
      log("购物车已删除");
    } catch (e) {
      log("删购物车出错 (不影响结果): " + (e && e.message ? e.message : e));
    }
    api.ucid = null;
  }
  api.deleteCart = deleteCart;

  // ---------- 抢场循环 (与 booking_core.acquire 相同模型) ----------
  async function acquire(targetDate, targetTime, courtPref, shouldStop) {
    const started = Date.now();
    let attempts = 0;
    let cycle = 0;
    let seenKey = null;
    log("开始持续轮询 " + targetDate + " " + targetTime +
      ": 查到就订, 订不到就再查再订 (上限 " + IGA_MAX_SECONDS + " 秒 / " +
      IGA_MAX_HOLD_ATTEMPTS + " 次占场, 或点停止)");
    for (;;) {
      cycle += 1;
      if (shouldStop && shouldStop()) throw new Stopped("用户手动停止");
      if (Date.now() - started >= IGA_MAX_SECONDS * 1000) {
        throw new Exhausted(IGA_MAX_SECONDS + " 秒内未订到, 结束 (轮询 " +
          cycle + " 轮, 占场尝试 " + attempts + " 次)");
      }
      if (api.cartCreatedAt && Date.now() - api.cartCreatedAt > 480000) {
        log("购物车超过 8 分钟, 重建");
        await createCart();
      }
      let ev = null;
      try {
        ev = await pollOnce(targetDate, targetTime);
      } catch (e) { // 网络抖动不退出循环
        if (cycle % 15 === 1) log("第 " + cycle + " 轮: 查询出错 (" + (e && e.message ? e.message : e) + "), 继续轮询…");
        ev = null;
      }
      if (!ev) {
        if (cycle % 15 === 1) log("第 " + cycle + " 轮: 还没查到可订的场, 继续轮询…");
        await sleep(800);
        continue;
      }
      const targetStart = ev.start;
      const ids = allCourtIds(ev);
      const key = ids.join(",");
      if (key !== seenKey) {
        const names = ids.map((c) => api.courtNames[c] || String(c));
        log("第 " + cycle + " 轮: 查到场地名单 [" + names.join(", ") + "], 开始占场");
        seenKey = key;
      }
      const ordered = courtPref === "last" ? [...ids].reverse() : [...ids];
      for (const cid of ordered) {
        if (shouldStop && shouldStop()) throw new Stopped("用户手动停止");
        if (attempts >= IGA_MAX_HOLD_ATTEMPTS) {
          throw new Exhausted("已尝试 " + IGA_MAX_HOLD_ATTEMPTS + " 次占场均未成功, 退出");
        }
        try {
          await hold(synthEv(targetStart, cid));
          log("占场成功: " + (api.courtNames[cid] || cid) +
            " (第 " + (attempts + 1) + " 次尝试)");
          return cid;
        } catch (e) {
          if (!(e instanceof Fail)) throw e;
          attempts += 1;
          log("占场失败 (第 " + attempts + "/" + IGA_MAX_HOLD_ATTEMPTS + " 次): " + e.message);
        }
      }
      await sleep(250);
    }
  }
  api.acquire = acquire;

  // ---------- 球员 (与 booking_core 相同的名单规则) ----------
  async function fetchPlayersPayload() {
    const res = await request("GET", "/org/" + IGA_ORG + "/client/load_players");
    return jsonOrFail(res, "load_players");
  }

  function playerDisplay(rec) {
    let name = String(rec.name || "").trim();
    if (!name) {
      name = ((rec.first_name || "") + " " + (rec.last_name || "")).trim();
    }
    return [name, String(rec.email || "").trim()];
  }

  function resolvePlayers(pl) {
    // 顶层对象 = 账户持有人 (Joueur 1). 候选 = players_memberships +
    // account_members 并集: 先按 person_key 去重, 再按姓名去重,
    // players_memberships 记录优先; 持有人本人不列入候选.
    const holder = {};
    for (const k of Object.keys(pl)) {
      if (k !== "key" && k !== "selectionKey") holder[k] = pl[k];
    }
    const [holderName, holderEmail] = playerDisplay(pl);
    const entries = [];
    const byKey = {};
    const byName = {};
    let firstMembershipKey = null;
    for (const source of ["players_memberships", "account_members"]) {
      const list = Array.isArray(pl[source]) ? pl[source] : [];
      for (const rec of list) {
        if (!rec || typeof rec !== "object") continue;
        const key = rec.person_key;
        const [name, email] = playerDisplay(rec);
        if (!key || !name) continue;
        if (source === "players_memberships" && firstMembershipKey === null) {
          firstMembershipKey = key;
        }
        const norm = name.toLowerCase();
        if (byKey[key] || byName[norm]) continue;
        if (norm === holderName.toLowerCase() &&
            email.toLowerCase() === holderEmail.toLowerCase()) continue;
        const entry = { person_key: key, name: name, email: email, source: source, record: rec };
        byKey[key] = entry;
        byName[norm] = entry;
        entries.push(entry);
      }
    }
    return { holder: holder, holderName: holderName, holderEmail: holderEmail,
             entries: entries, firstMembershipKey: firstMembershipKey };
  }

  function defaultPlayer2(entries, firstMembershipKey) {
    if (firstMembershipKey) {
      const hit = entries.find((e) => e.person_key === firstMembershipKey);
      if (hit) return hit;
    }
    return entries.length ? entries[0] : null;
  }

  async function listPlayers() {
    const pl = await fetchPlayersPayload();
    const r = resolvePlayers(pl);
    const def = defaultPlayer2(r.entries, r.firstMembershipKey);
    return {
      holder: { name: r.holderName, email: r.holderEmail },
      players: r.entries.map((e) => ({
        person_key: e.person_key, name: e.name, email: e.email, source: e.source,
      })),
      defaultKey: def ? def.person_key : null,
    };
  }
  api.listPlayers = listPlayers;

  async function setPlayers(inv, player2Key) {
    // Joueur 1 = 持有人 (顶层对象), Joueur 2 = player2Key 指定的成员;
    // 找不到/未指定时用通用默认规则. 只发一个球员会 422, 必须两个.
    const items = (inv && inv.invoice_items) || [];
    if (!items.length) throw new Fail("购物车里没有可挂球员的项目");
    const pl = await fetchPlayersPayload();
    const r = resolvePlayers(pl);
    if (!r.entries.length) {
      throw new Fail("账号里没有其他成员可作第二球员 (load_players 名单为空), " +
        "无法设置球员: 预订要求两位球员");
    }
    let chosen = null;
    if (player2Key) {
      chosen = r.entries.find((e) => e.person_key === player2Key) || null;
      if (!chosen) {
        log("所选球员 2 (person_key=" + player2Key + ") 在当前账号里找不到, 改用默认球员 2");
      }
    }
    if (!chosen) {
      chosen = defaultPlayer2(r.entries, r.firstMembershipKey);
      log("球员 2 使用默认: " + chosen.name + " <" + chosen.email + "> (" + chosen.source + ")");
    }
    const player2 = {};
    for (const k of Object.keys(chosen.record)) {
      if (k !== "key" && k !== "selectionKey") player2[k] = chosen.record[k];
    }
    const body = {
      invoice_item_ids: [items[0].id],
      players: [r.holder, player2],
      allow_partial: false,
    };
    const res = await request("POST", "/org/" + IGA_ORG + "/cart/booking_players/bulk", body);
    if (res.status !== 200) {
      const text = await bodyText(res);
      throw new Fail("设置球员失败: HTTP " + res.status + " " + text.slice(0, 300));
    }
    log("球员已设置: Joueur 1 (持有人) + Joueur 2 (" + chosen.name + " <" + chosen.email + ">)");
    return chosen;
  }
  api.setPlayers = setPlayers;

  // ---------- 主流程 (booking_core.book 的同序移植, 无付款步骤) ----------
  async function runBooking(opts) {
    const courtPref = opts.courtPref || "last";
    const player2Key = opts.player2Key || null;
    const shouldStop = opts.shouldStop || null;
    const result = {
      success: false, status: "failed",
      date: opts.date, time: opts.time || "17:00",
      courtId: null, courtName: null, total: null,
      handoff: false, message: "",
    };
    try {
      const maxTotal = Number(opts.maxTotal);
      if (!Number.isFinite(maxTotal) || maxTotal <= 0) {
        throw new Fail("金额上限设置不对: " + String(opts.maxTotal));
      }
      await connected();
      await refreshCsrf();
      await createCart();
      await acquire(opts.date, result.time, courtPref, shouldStop);
      const [, inv] = await readCart();
      result.total = checkTotal(inv, maxTotal);
      await setPlayers(inv, player2Key);
      result.courtId = api.heldCourtId;
      result.courtName = api.courtNames[api.heldCourtId] || null;
      // 交接前再读一次购物车, 确认总价仍然合规, 并作为展示金额
      const [, inv2] = await readCart();
      result.total = checkTotal(inv2, maxTotal);
      result.success = true;
      result.status = "success";
      result.handoff = true;
      result.message = "已抢到场并填好球员 — 请在页面上完成付款";
      log("已抢到场并填好球员, 总价 " + result.total.toFixed(2) +
        " $; 付款请在平台结算页完成 (本插件不处理付款)");
    } catch (e) {
      if (e instanceof Stopped) {
        result.status = "stopped";
        result.message = e.message || "用户手动停止";
        log("已停止: " + result.message + " (未订到, 未扣款)");
      } else if (e instanceof Exhausted) {
        result.status = "exhausted";
        result.message = e.message;
        log("未订到, 结束: " + e.message);
      } else if (e instanceof Fail) {
        result.status = "failed";
        result.message = e.message;
        log("中止: " + e.message);
      } else {
        result.status = "failed";
        result.message = String(e && e.message ? e.message : e);
        log("中止: " + result.message);
      }
    } finally {
      if (result.success) {
        // 购物车保留在当前浏览器会话里, 等用户在结算页付款
        api.ucid = null;
        log("购物车已保留 (占位有时限, 请尽快完成付款)");
      } else if (api.ucid) {
        await deleteCart();
      }
    }
    return result;
  }
  api.runBooking = runBooking;

  return api;
}

const IgaApi = {
  createApi: createApi,
  Fail: Fail,
  Stopped: Stopped,
  Exhausted: Exhausted,
  ORG: IGA_ORG,
  PACKAGE_ID: IGA_PACKAGE_ID,
  PACKAGE_PAGE: IGA_PACKAGE_PAGE,
  MAX_SECONDS: IGA_MAX_SECONDS,
  MAX_HOLD_ATTEMPTS: IGA_MAX_HOLD_ATTEMPTS,
};

if (typeof globalThis !== "undefined") globalThis.IgaApi = IgaApi;
if (typeof module !== "undefined" && module.exports) module.exports = IgaApi;

/* ================= stats.js ================= */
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
 *     approximation: an invoice verified from its PDF was in fact
 *     partially refunded, so lesson totals can be a few dollars low.
 *     See the panel caveat.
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

/* ================= content.js ================= */
"use strict";
/*
 * IGA 订场助手 — content script (panel UI).
 *
 * Injects a fixed-position panel into activitymessenger.com/org/* pages.
 * The panel never handles login or payment: the user logs into the site
 * themselves (the whole point — the cart is bound to this browser
 * session), and the run ends by navigating to the
 * platform's own package page with the cart held, so the user pays
 * through the site's own checkout.
 *
 * Settings (lang, date, time, court pref, max total, Joueur 2
 * selection by person_key) persist in script storage (GM storage in this port).
 */
(function () {
  if (window.__igaPanelLoaded) return;
  window.__igaPanelLoaded = true;

  const PACKAGE_URL = "https://activitymessenger.com/org/2904/package/2452";
  const STORE_KEYS = ["iga_lang", "iga_date", "iga_time", "iga_courtPref",
    "iga_maxTotal", "iga_player2", "iga_handoff"];

  const STR = {
    zh: {
      title: "IGA 订场助手",
      loggedIn: "已登录",
      notLoggedIn: "未登录: 请先在本页登录",
      checking: "正在检查登录状态…",
      date: "日期",
      time: "时间",
      courtPref: "场地偏好",
      prefLast: "最后一个",
      prefFirst: "第一个",
      joueur1: "球员 1 (持有人)",
      joueur2: "球员 2",
      start: "开始订票",
      stop: "停止",
      running: "抢场中…",
      advanced: "高级",
      maxTotal: "最高金额 ($)",
      noMembers: "(账号里没有其他成员)",
      loadingPlayers: "正在加载球员名单…",
      playersLoadFailed: "球员名单加载失败",
      statusIdle: "",
      statusStopped: "已停止 (未订到, 未扣款)",
      statusExhausted: "未订到: 已到达上限",
      statusFailed: "已中止",
      handoffTitle: "已抢到场, 请完成付款",
      handoffBody: "场地已占住并填好球员。请在本页面的购物车/结算处完成付款 — 占位约 10 分钟内有效, 请尽快付款。",
      handoffCourt: "场地",
      handoffWhen: "时间",
      handoffTotal: "总价",
      refreshPlayers: "刷新球员名单",
      needLoginFirst: "请先在本网站登录, 再开始订票",
      stats: "📊 支出统计",
      statsYear: "年份",
      statsLoading: "正在统计…",
      colMonth: "月份",
      colCourts: "订场（次）",
      colCourtAmt: "订场 $",
      colLessons: "私教（次）",
      colLessonAmt: "私教课 $",
      colTotal: "合计",
      statsMonths: "1月|2月|3月|4月|5月|6月|7月|8月|9月|10月|11月|12月",
      statsCaveat: "注：平台上已取消的私教课，其教练费发票在账号里读不到；已取消的教练费发票按 0 $ 计，私教总额可能有几 $ 出入。",
      statsError: "统计失败",
      statsNeedLogin: "未登录：请先在本页登录后再查看统计",
      statsEmpty: "该年份没有支出记录",
    },
    en: {
      title: "IGA Booking Helper",
      loggedIn: "Logged in",
      notLoggedIn: "Not logged in: please log in on this page first",
      checking: "Checking login state…",
      date: "Date",
      time: "Time",
      courtPref: "Court preference",
      prefLast: "Last court",
      prefFirst: "First court",
      joueur1: "Player 1 (holder)",
      joueur2: "Player 2",
      start: "Start booking",
      stop: "Stop",
      running: "Booking…",
      advanced: "Advanced",
      maxTotal: "Max total ($)",
      noMembers: "(no other members on this account)",
      loadingPlayers: "Loading player list…",
      playersLoadFailed: "Failed to load player list",
      statusIdle: "",
      statusStopped: "Stopped (nothing booked, nothing charged)",
      statusExhausted: "Not booked: limits reached",
      statusFailed: "Aborted",
      handoffTitle: "Court held — please complete payment",
      handoffBody: "The court is held and players are set. Please complete payment in this page's cart/checkout — the hold is valid for about 10 minutes, pay soon.",
      handoffCourt: "Court",
      handoffWhen: "When",
      handoffTotal: "Total",
      refreshPlayers: "Refresh player list",
      needLoginFirst: "Please log in on this site before starting",
      stats: "📊 Spending stats",
      statsYear: "Year",
      statsLoading: "Loading stats…",
      colMonth: "Month",
      colCourts: "Courts",
      colCourtAmt: "Courts $",
      colLessons: "Lessons",
      colLessonAmt: "Lessons $",
      colTotal: "Total",
      statsMonths: "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec",
      statsCaveat: "Note: coach-fee invoices for lessons cancelled on the platform can't be read from the account, and cancelled coach invoices count as 0 $, so lesson totals may differ by a few dollars.",
      statsError: "Stats failed",
      statsNeedLogin: "Not logged in: please log in on this page to view stats",
      statsEmpty: "No spending records for this year",
    },
  };

  // ---------- settings ----------
  const settings = {
    lang: "zh",
    date: "",
    time: "17:00",
    courtPref: "last",
    maxTotal: 50,
    player2: null, // {person_key, name, email}
  };

  function todayPlus3() {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  // PORT: chrome.storage.local replaced by GM storage (synchronous
  // underneath; the Promise wrappers keep the call sites unchanged).
  // A null value deletes the key, mirroring how the panel clears
  // iga_handoff by storing null. If the GM functions are unavailable in
  // this script manager, fall back to the site's localStorage so the
  // panel still works (settings then live in the site's storage).
  function lsGet(k) {
    try {
      const v = localStorage.getItem("iga_us_" + k);
      return v === null ? undefined : JSON.parse(v);
    } catch (e) { return undefined; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem("iga_us_" + k, JSON.stringify(v)); }
    catch (e) { /* ignore */ }
  }
  function lsDel(k) {
    try { localStorage.removeItem("iga_us_" + k); } catch (e) { /* ignore */ }
  }
  function storageGet(keys) {
    const items = {};
    try {
      for (const k of keys) {
        const v = typeof GM_getValue === "function"
          ? GM_getValue(k, undefined) : lsGet(k);
        if (v !== undefined) items[k] = v;
      }
    } catch (e) { /* storage unavailable — fall through with defaults */ }
    return Promise.resolve(items);
  }
  function storageSet(obj) {
    try {
      for (const k of Object.keys(obj)) {
        if (obj[k] === null || obj[k] === undefined) {
          if (typeof GM_deleteValue === "function") GM_deleteValue(k);
          else lsDel(k);
        } else if (typeof GM_setValue === "function") GM_setValue(k, obj[k]);
        else lsSet(k, obj[k]);
      }
    } catch (e) { /* ignore */ }
    return Promise.resolve();
  }

  async function loadSettings() {
    const s = await storageGet(STORE_KEYS);
    if (s.iga_lang === "en" || s.iga_lang === "zh") settings.lang = s.iga_lang;
    settings.date = s.iga_date || todayPlus3();
    settings.time = s.iga_time || "17:00";
    settings.courtPref = s.iga_courtPref === "first" ? "first" : "last";
    const mt = Number(s.iga_maxTotal);
    settings.maxTotal = Number.isFinite(mt) && mt > 0 ? mt : 50;
    settings.player2 = s.iga_player2 || null;
    return s;
  }

  function persistSettings() {
    storageSet({
      iga_lang: settings.lang,
      iga_date: el.date.value,
      iga_time: el.time.value,
      iga_courtPref: el.pref.value,
      iga_maxTotal: Number(el.max.value) || 50,
      iga_player2: settings.player2,
    });
  }

  function persistPlayerChoice() {
    const opt = el.j2.options[el.j2.selectedIndex];
    if (!opt || !opt.value) return;
    settings.player2 = {
      person_key: opt.value,
      name: opt.dataset.name || opt.textContent,
      email: opt.dataset.email || "",
    };
    persistSettings();
  }

  // ---------- DOM ----------
  const el = {};
  let api = null;
  let running = false;
  let stopFlag = false;
  let clockTimer = null;
  let statsData = null; // cached {rows, bookings} from IgaStats.fetchSpendingData
  let statsLoading = false;

  function t(key) { return STR[settings.lang][key] || key; }

  function buildPanel() {
    const root = document.createElement("div");
    root.id = "iga-panel-root";
    root.className = "iga-hidden";
    root.innerHTML =
      '<div class="iga-card">' +
      '  <div class="iga-header">' +
      '    <span class="iga-title" data-i18n="title"></span>' +
      '    <span class="iga-header-btns">' +
      '      <button type="button" id="iga-lang" class="iga-mini-btn">EN</button>' +
      '      <button type="button" id="iga-close" class="iga-mini-btn" title="Close">✕</button>' +
      "    </span>" +
      "  </div>" +
      '  <div id="iga-handoff" class="iga-handoff iga-hidden"></div>' +
      '  <div id="iga-login" class="iga-login"></div>' +
      '  <div class="iga-row">' +
      '    <label data-i18n="date"></label>' +
      '    <input type="date" id="iga-date">' +
      "  </div>" +
      '  <div class="iga-row iga-row-2col">' +
      '    <span><label data-i18n="time"></label><input type="time" id="iga-time"></span>' +
      '    <span><label data-i18n="courtPref"></label>' +
      '      <select id="iga-pref">' +
      '        <option value="last" data-i18n="prefLast"></option>' +
      '        <option value="first" data-i18n="prefFirst"></option>' +
      "      </select></span>" +
      "  </div>" +
      '  <div class="iga-row">' +
      '    <label data-i18n="joueur1"></label>' +
      '    <span id="iga-j1" class="iga-static">—</span>' +
      "  </div>" +
      '  <div class="iga-row">' +
      '    <label data-i18n="joueur2"></label>' +
      '    <span class="iga-j2-wrap"><select id="iga-j2"></select>' +
      '    <button type="button" id="iga-refresh-players" class="iga-mini-btn" title="">↻</button></span>' +
      "  </div>" +
      '  <div id="iga-clock" class="iga-clock">--:--:--</div>' +
      '  <button type="button" id="iga-start" class="iga-start-btn"></button>' +
      '  <button type="button" id="iga-stop" class="iga-stop-btn iga-hidden"></button>' +
      '  <details class="iga-adv">' +
      '    <summary data-i18n="advanced"></summary>' +
      '    <div class="iga-row"><label data-i18n="maxTotal"></label>' +
      '    <input type="number" id="iga-max" step="0.01" min="0"></div>' +
      "  </details>" +
      '  <div id="iga-status" class="iga-status"></div>' +
      '  <div id="iga-log" class="iga-log"></div>' +
      '  <button type="button" id="iga-stats-btn" class="iga-stats-btn"></button>' +
      '  <div id="iga-stats" class="iga-stats iga-hidden">' +
      '    <div class="iga-stats-controls">' +
      '      <label data-i18n="statsYear"></label>' +
      '      <select id="iga-stats-year"></select>' +
      "    </div>" +
      '    <div id="iga-stats-body"></div>' +
      "  </div>" +
      "</div>";
    document.documentElement.appendChild(root);

    el.root = root;
    el.login = root.querySelector("#iga-login");
    el.handoff = root.querySelector("#iga-handoff");
    el.date = root.querySelector("#iga-date");
    el.time = root.querySelector("#iga-time");
    el.pref = root.querySelector("#iga-pref");
    el.j1 = root.querySelector("#iga-j1");
    el.j2 = root.querySelector("#iga-j2");
    el.clock = root.querySelector("#iga-clock");
    el.start = root.querySelector("#iga-start");
    el.stop = root.querySelector("#iga-stop");
    el.max = root.querySelector("#iga-max");
    el.status = root.querySelector("#iga-status");
    el.log = root.querySelector("#iga-log");
    el.langBtn = root.querySelector("#iga-lang");
    el.refreshPlayers = root.querySelector("#iga-refresh-players");
    el.statsBtn = root.querySelector("#iga-stats-btn");
    el.stats = root.querySelector("#iga-stats");
    el.statsYear = root.querySelector("#iga-stats-year");
    el.statsBody = root.querySelector("#iga-stats-body");

    root.querySelector("#iga-close").addEventListener("click", () => togglePanel(false));
    el.langBtn.addEventListener("click", () => {
      settings.lang = settings.lang === "zh" ? "en" : "zh";
      persistSettings();
      applyStrings();
      if (statsData) renderStats();
    });
    for (const input of [el.date, el.time, el.pref, el.max]) {
      input.addEventListener("change", persistSettings);
    }
    el.j2.addEventListener("change", persistPlayerChoice);
    el.refreshPlayers.addEventListener("click", () => loadPlayers());
    el.start.addEventListener("click", startRun);
    el.stop.addEventListener("click", () => { stopFlag = true; });
    el.statsBtn.addEventListener("click", toggleStats);
    el.statsYear.addEventListener("change", renderStats);

    clockTimer = setInterval(updateClock, 200);
    updateClock();
  }

  function updateClock() {
    if (!el.clock) return;
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    el.clock.textContent = p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  function applyStrings() {
    const s = STR[settings.lang];
    el.root.querySelectorAll("[data-i18n]").forEach((node) => {
      const key = node.getAttribute("data-i18n");
      if (s[key]) node.textContent = s[key];
    });
    el.start.textContent = s.start;
    el.stop.textContent = s.stop;
    el.statsBtn.textContent = s.stats;
    el.langBtn.textContent = settings.lang === "zh" ? "EN" : "中文";
    el.refreshPlayers.title = s.refreshPlayers;
    if (running) el.start.textContent = s.running;
  }

  function applySettingsToInputs() {
    el.date.value = settings.date;
    el.time.value = settings.time;
    el.pref.value = settings.courtPref;
    el.max.value = settings.maxTotal;
  }

  function appendLog(line) {
    if (!el.log) return;
    const div = document.createElement("div");
    div.textContent = line;
    el.log.appendChild(div);
    el.log.scrollTop = el.log.scrollHeight;
  }

  function setStatus(text, kind) {
    el.status.textContent = text || "";
    el.status.className = "iga-status" + (kind ? " iga-status-" + kind : "");
  }

  // ---------- API wiring ----------
  function makeApi() {
    return window.IgaApi.createApi({
      baseUrl: "",
      fetch: (url, opts) => fetch(url, opts),
      getToken: () => {
        const m = document.querySelector('meta[name="csrf-token"]');
        return m ? m.getAttribute("content") : null;
      },
      refreshToken: async () => {
        const r = await fetch(location.href, { credentials: "same-origin" });
        const html = await r.text();
        const m = html.match(/<meta name="csrf-token" content="([^"]+)"/);
        if (!m) throw new window.IgaApi.Fail("CSRF token not found on page");
        return m[1];
      },
      log: appendLog,
    });
  }

  async function loadPlayers() {
    if (!api) api = makeApi();
    el.login.textContent = t("checking");
    try {
      const name = await api.connected();
      el.login.textContent = name ? (t("loggedIn") + ": " + name) : t("loggedIn");
      el.login.classList.add("iga-login-ok");
      el.login.classList.remove("iga-login-bad");
    } catch (e) {
      el.login.textContent = t("notLoggedIn");
      el.login.classList.add("iga-login-bad");
      el.login.classList.remove("iga-login-ok");
      return;
    }
    el.j2.innerHTML = "";
    const loading = document.createElement("option");
    loading.textContent = t("loadingPlayers");
    loading.value = "";
    el.j2.appendChild(loading);
    try {
      const lp = await api.listPlayers();
      el.j1.textContent = lp.holder.name || "—";
      el.j2.innerHTML = "";
      if (!lp.players.length) {
        const o = document.createElement("option");
        o.textContent = t("noMembers");
        o.value = "";
        el.j2.appendChild(o);
        return;
      }
      for (const p of lp.players) {
        const o = document.createElement("option");
        o.value = p.person_key;
        o.textContent = p.email ? (p.name + " <" + p.email + ">") : p.name;
        o.dataset.name = p.name;
        o.dataset.email = p.email || "";
        el.j2.appendChild(o);
      }
      const saved = settings.player2;
      if (saved && saved.person_key &&
          lp.players.some((p) => p.person_key === saved.person_key)) {
        el.j2.value = saved.person_key;
      } else if (lp.defaultKey) {
        el.j2.value = lp.defaultKey;
      }
      persistPlayerChoice();
    } catch (e) {
      el.j2.innerHTML = "";
      const o = document.createElement("option");
      o.textContent = t("playersLoadFailed");
      o.value = "";
      el.j2.appendChild(o);
      appendLog("[" + new Date().toLocaleTimeString() + "] " +
        t("playersLoadFailed") + ": " + (e && e.message ? e.message : e));
    }
  }

  // ---------- run ----------
  async function startRun() {
    if (running) return;
    if (!api) api = makeApi();
    persistSettings();
    running = true;
    stopFlag = false;
    el.start.disabled = true;
    el.start.textContent = t("running");
    el.stop.classList.remove("iga-hidden");
    setStatus("", "");
    let res;
    try {
      res = await api.runBooking({
        date: el.date.value,
        time: el.time.value || "17:00",
        courtPref: el.pref.value,
        maxTotal: Number(el.max.value) || 50,
        player2Key: el.j2.value || null,
        shouldStop: () => stopFlag,
      });
    } finally {
      running = false;
      el.start.disabled = false;
      el.start.textContent = t("start");
      el.stop.classList.add("iga-hidden");
    }
    if (res.success && res.handoff) {
      await storageSet({
        iga_handoff: {
          courtName: res.courtName,
          date: res.date,
          time: res.time,
          total: res.total,
          ts: Date.now(),
        },
      });
      location.href = PACKAGE_URL;
      return;
    }
    if (res.status === "stopped") setStatus(t("statusStopped") + " — " + res.message, "warn");
    else if (res.status === "exhausted") setStatus(t("statusExhausted") + " — " + res.message, "warn");
    else setStatus(t("statusFailed") + ": " + res.message, "bad");
  }

  // ---------- spending stats (read-only; see stats.js) ----------
  function fmtMoney(n) {
    return n.toLocaleString("en-US", {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
  }

  function statsMessage(text, bad) {
    el.statsBody.innerHTML = "";
    const div = document.createElement("div");
    div.className = "iga-stats-msg" + (bad ? " iga-stats-msg-bad" : "");
    div.textContent = text;
    el.statsBody.appendChild(div);
  }

  function toggleStats() {
    const show = el.stats.classList.contains("iga-hidden");
    el.stats.classList.toggle("iga-hidden", !show);
    if (show && !statsData && !statsLoading) loadStats();
  }

  async function loadStats() {
    if (!window.IgaStats) {
      statsMessage(t("statsError") + ": stats.js not loaded", true);
      return;
    }
    statsLoading = true;
    statsMessage(t("statsLoading"), false);
    try {
      statsData = await window.IgaStats.fetchSpendingData((u, o) => fetch(u, o));
    } catch (e) {
      if (e && (e.status === 401 || e.status === 403)) {
        statsMessage(t("statsNeedLogin"), true);
      } else {
        statsMessage(t("statsError") + ": " + (e && e.message ? e.message : e), true);
      }
      return;
    } finally {
      statsLoading = false;
    }
    const years = window.IgaStats.availableYears(statsData.rows, statsData.bookings);
    el.statsYear.innerHTML = "";
    for (const y of years) {
      const o = document.createElement("option");
      o.value = String(y);
      o.textContent = String(y);
      el.statsYear.appendChild(o);
    }
    const now = new Date().getFullYear();
    el.statsYear.value = years.includes(now) ? String(now) : String(years[0] || now);
    renderStats();
  }

  function renderStats() {
    if (!statsData || !window.IgaStats) return;
    const year = Number(el.statsYear.value) || new Date().getFullYear();
    let agg;
    try {
      agg = window.IgaStats.aggregate(statsData.rows, statsData.bookings, year);
    } catch (e) {
      statsMessage(t("statsError") + ": " + (e && e.message ? e.message : e), true);
      return;
    }
    el.statsBody.innerHTML = "";
    if (!agg.months.length) {
      statsMessage(t("statsEmpty"), false);
      return;
    }
    const monthNames = t("statsMonths").split("|");
    const table = document.createElement("table");
    table.className = "iga-stats-table";
    const head = document.createElement("tr");
    for (const key of ["colMonth", "colCourts", "colCourtAmt",
                       "colLessons", "colLessonAmt", "colTotal"]) {
      const th = document.createElement("th");
      th.textContent = t(key);
      head.appendChild(th);
    }
    table.appendChild(head);
    function addRow(label, counts, isTotal) {
      const tr = document.createElement("tr");
      if (isTotal) tr.className = "iga-stats-total-row";
      const cells = [label, String(counts[0]), fmtMoney(counts[1]),
        String(counts[2]), fmtMoney(counts[3]), fmtMoney(counts[4])];
      for (const c of cells) {
        const td = document.createElement("td");
        td.textContent = c;
        tr.appendChild(td);
      }
      table.appendChild(tr);
    }
    for (const m of agg.months) {
      addRow(monthNames[m.month - 1] || String(m.month),
        [m.courtCount, m.courtTotal, m.lessonCount, m.lessonTotal, m.total], false);
    }
    const tt = agg.totals;
    addRow(t("colTotal"),
      [tt.courtCount, tt.courtTotal, tt.lessonCount, tt.lessonTotal, tt.grandTotal], true);
    el.statsBody.appendChild(table);
    const caveat = document.createElement("div");
    caveat.className = "iga-stats-caveat";
    caveat.textContent = t("statsCaveat");
    el.statsBody.appendChild(caveat);
  }

  // ---------- panel toggle / handoff ----------
  function togglePanel(force) {
    const show = typeof force === "boolean" ? force : el.root.classList.contains("iga-hidden");
    el.root.classList.toggle("iga-hidden", !show);
    if (show) loadPlayers();
  }

  function showHandoff(rec) {
    const s = STR[settings.lang];
    const money = typeof rec.total === "number" ? rec.total.toFixed(2) + " $" : "—";
    el.handoff.innerHTML =
      "<strong>" + s.handoffTitle + "</strong>" +
      "<div>" + s.handoffCourt + ": " + (rec.courtName || "—") + "</div>" +
      "<div>" + s.handoffWhen + ": " + rec.date + " " + rec.time + "</div>" +
      "<div>" + s.handoffTotal + ": " + money + "</div>" +
      "<div>" + s.handoffBody + "</div>";
    el.handoff.classList.remove("iga-hidden");
  }

  // PORT: no background worker / toolbar icon in a userscript. A small
  // floating button toggles the panel instead (the panel also auto-opens
  // on the package page — see init — mirroring the old icon-click flow).
  function addLauncherButton() {
    if (document.getElementById("iga-launcher")) return;
    const btn = document.createElement("button");
    btn.id = "iga-launcher";
    btn.type = "button";
    btn.textContent = "\uD83C\uDFBE IGA";
    btn.addEventListener("click", () => togglePanel());
    document.documentElement.appendChild(btn);
  }

  // ---------- init ----------
  (async function init() {
    const stored = await loadSettings();
    buildPanel();
    addLauncherButton();
    applyStrings();
    applySettingsToInputs();
    const rec = stored.iga_handoff;
    if (rec && rec.ts && Date.now() - rec.ts < 10 * 60 * 1000) {
      await storageSet({ iga_handoff: null });
      togglePanel(true);
      showHandoff(rec);
    } else if (location.href.indexOf(PACKAGE_URL) === 0) {
      // PORT: landing on the package page opens the panel, like the
      // extension's toolbar icon used to.
      togglePanel(true);
    }
  })();
})();

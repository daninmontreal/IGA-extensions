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

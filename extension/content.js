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
 * selection by person_key) persist in chrome.storage.local.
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

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (items) => resolve(items || {}));
      } catch (e) { resolve({}); }
    });
  }
  function storageSet(obj) {
    return new Promise((resolve) => {
      try { chrome.storage.local.set(obj, () => resolve()); }
      catch (e) { resolve(); }
    });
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

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === "IGA_TOGGLE_PANEL") togglePanel();
    if (msg.type === "IGA_OPEN_PANEL") togglePanel(true);
  });

  // ---------- init ----------
  (async function init() {
    const stored = await loadSettings();
    buildPanel();
    applyStrings();
    applySettingsToInputs();
    const rec = stored.iga_handoff;
    if (rec && rec.ts && Date.now() - rec.ts < 10 * 60 * 1000) {
      await storageSet({ iga_handoff: null });
      togglePanel(true);
      showHandoff(rec);
    }
  })();
})();

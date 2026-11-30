/* 大学英语机考 · 网络模拟测试
 * 纯前端、无依赖，支持 file:// 双击打开。
 * 题库随机组卷：每次「开始考试」按模块从题池抽样，卷面存入 localStorage 以便恢复。
 */
(function () {
  "use strict";

  var D = window.EXAM_DATA || {};
  var STORE_KEY = "cet-mock-exam-v2";

  /* ------------------------------------------------------------------ *
   *  板块定义
   *  group: listen = 听力卷（100 分） / read = 读写卷（100 分）
   * ------------------------------------------------------------------ */
  var SECTIONS = [
    { id: "listening", name: "听力理解（单选 + 多选）", short: "听力",         pts: 100, kind: "listening", group: "listen" },
    { id: "match",     name: "长篇阅读（信息匹配）",   short: "长篇匹配",     pts: 20,  kind: "match",     group: "read" },
    { id: "reading",   name: "课文阅读理解",           short: "阅读理解",     pts: 20,  kind: "mcq",       group: "read" },
    { id: "cloze",     name: "课文 summary 完形填空",  short: "summary 完形", pts: 8,   kind: "cloze",     group: "read" },
    { id: "bankFill",  name: "选词填空",               short: "选词填空",     pts: 10,  kind: "bankfill",  group: "read" },
    { id: "wordForm",  name: "词形填空",               short: "词形填空",     pts: 10,  kind: "wordform",  group: "read" },
    { id: "meaningFill", name: "根据词意填空",         short: "词意填空",     pts: 17,  kind: "meaning",   group: "read" },
    { id: "translation", name: "段落汉译英",           short: "汉译英",       pts: 15,  kind: "trans",     group: "read" }
  ];

  /* 组卷参数：每模块抽取数量 */
  var DRAW = {
    listenClips: 5,     // 5 段音频 × 4 题 = 20 题
    reading: 10,        // 从 24 题池抽 10
    bankFill: 10,       // 从 30 题池抽 10，另配 5 个干扰词
    wordForm: 10,       // 同上
    meaningFill: 17,    // 从 51 题池抽 17
    translation: 1      // 从 6 篇池抽 1
  };
  var LISTEN_PER_CLIP = 4;      // 每段音频固定 4 题
  var LISTEN_PTS = 5;           // 听力每题 5 分（20×5=100）

  function activeSections() {
    var sc = (state && state.scope) || "all";
    return SECTIONS.filter(function (s) {
      if (sc === "all") return true;
      if (sc === "listen") return s.group === "listen";
      return s.group === "read";
    });
  }

  /* ------------------------------------------------------------------ *
   *  状态
   * ------------------------------------------------------------------ */
  var state = null;

  function blankState() {
    return {
      phase: "start",
      section: 0,
      paused: false,
      lastTick: 0,
      scope: "all",
      paper: null,                 // 组出的卷子
      answers: {
        listening: {}, match: {}, reading: {}, cloze: {},
        bankFill: {}, wordForm: {}, meaningFill: {}, translation: ""
      },
      selfScore: null,
      startedAt: 0,
      endsAt: 0,
      remaining: 0,
      duration: 120,
      timerOn: true,
      submittedAt: 0,
      usedMs: 0
    };
  }

  /* ------------------------------------------------------------------ *
   *  工具
   * ------------------------------------------------------------------ */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function norm(s) {
    return String(s == null ? "" : s).trim().toLowerCase().replace(/\s+/g, " ")
      .replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function fmtClock(ms) {
    if (ms < 0) ms = 0;
    var t = Math.floor(ms / 1000);
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h > 0 ? h + ":" + pad2(m) + ":" + pad2(s) : pad2(m) + ":" + pad2(s);
  }
  function shuffle(a) {
    var arr = a.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function sample(a, n) { return shuffle(a).slice(0, Math.min(n, a.length)); }
  function byId(list, id) {
    if (!list) return null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 1900);
  }

  function save() {
    try {
      var copy = JSON.parse(JSON.stringify(state));
      copy.savedAt = Date.now();
      localStorage.setItem(STORE_KEY, JSON.stringify(copy));
    } catch (e) { /* ignore */ }
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function clearSaved() { try { localStorage.removeItem(STORE_KEY); } catch (e) {} }

  /* ------------------------------------------------------------------ *
   *  组卷
   * ------------------------------------------------------------------ */
  function buildPaper() {
    var clips = (D.listening && D.listening.clips) || [];
    var reading = (D.reading && D.reading.items) || [];
    var cloze = (D.cloze && D.cloze.items) || [];
    var bf = (D.bankFill && D.bankFill.items) || [];
    var wf = (D.wordForm && D.wordForm.items) || [];
    var mf = (D.meaningFill && D.meaningFill.items) || [];
    var tr = (D.translation && D.translation.items) || [];
    var sets = Object.keys((D.longReading && D.longReading.sets) || {});

    var pickedBf = sample(bf, DRAW.bankFill);
    var pickedWf = sample(wf, DRAW.wordForm);

    function makeBank(picked, allItems, keyOf, nDistract) {
      var used = picked.map(keyOf);
      var others = [];
      allItems.forEach(function (it) {
        var w = keyOf(it);
        if (used.indexOf(w) < 0 && others.indexOf(w) < 0) others.push(w);
      });
      var words = shuffle(used.concat(sample(others, nDistract)));
      return words.map(function (w, i) {
        return { letter: String.fromCharCode(65 + i), word: w };
      });
    }

    return {
      listenClipIds: sample(clips, DRAW.listenClips).map(function (c) { return c.id; }),
      setKey: sets.length ? sample(sets, 1)[0] : "",
      readingIds: sample(reading, DRAW.reading).map(function (q) { return q.id; }),
      clozeId: cloze.length ? sample(cloze, 1)[0].id : null,
      bankFillIds: pickedBf.map(function (x) { return x.id; }),
      bankFillBank: makeBank(pickedBf, bf, function (x) { return norm(x.answer); }, 5),
      wordFormIds: pickedWf.map(function (x) { return x.id; }),
      wordFormBank: makeBank(pickedWf, wf, function (x) { return norm(x.hint); }, 5),
      meaningIds: sample(mf, DRAW.meaningFill).map(function (x) { return x.id; }),
      transId: tr.length ? sample(tr, 1)[0].id : null,
      builtAt: Date.now()
    };
  }

  function clips() {
    var out = [];
    ((state.paper && state.paper.listenClipIds) || []).forEach(function (id) {
      var c = byId((D.listening && D.listening.clips) || [], id);
      if (c) out.push(c);
    });
    return out;
  }
  function listenQuestions() {
    var out = [];
    clips().forEach(function (c) { (c.questions || []).forEach(function (q) { out.push(q); }); });
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  进度 / 计数
   * ------------------------------------------------------------------ */
  function countOf(sec) {
    var p = state.paper;
    if (!p) return 0;
    switch (sec.id) {
      case "listening": return listenQuestions().length;
      case "match": return ((D.longReading.sets[p.setKey] || {}).statements || []).length;
      case "reading": return p.readingIds.length;
      case "cloze": return (byId(D.cloze.items, p.clozeId) || { answers: {} }).answers ? Object.keys((byId(D.cloze.items, p.clozeId) || {}).answers || {}).length : 0;
      case "bankFill": return p.bankFillIds.length;
      case "wordForm": return p.wordFormIds.length;
      case "meaningFill": return p.meaningIds.length;
      case "translation": return 1;
    }
    return 0;
  }

  function sectionProgress(sec) {
    var a = state.answers, p = state.paper, done = 0;
    if (!p) return { done: 0, total: 0 };
    if (sec.id === "listening") {
      done = listenQuestions().filter(function (q) {
        var v = a.listening[q.id];
        return Array.isArray(v) ? v.length > 0 : !!v;
      }).length;
    } else if (sec.id === "match") {
      var sts = (D.longReading.sets[p.setKey] || {}).statements || [];
      done = sts.filter(function (s) { return !!a.match[s.num]; }).length;
    } else if (sec.id === "reading") {
      done = p.readingIds.filter(function (id) { return !!a.reading[id]; }).length;
    } else if (sec.id === "cloze") {
      done = Object.keys(a.cloze).filter(function (k) { return !!a.cloze[k]; }).length;
    } else if (sec.id === "bankFill") {
      done = p.bankFillIds.filter(function (id) { return !!a.bankFill[id]; }).length;
    } else if (sec.id === "wordForm") {
      done = p.wordFormIds.filter(function (id) { return !!String(a.wordForm[id] || "").trim(); }).length;
    } else if (sec.id === "meaningFill") {
      done = p.meaningIds.filter(function (id) { return !!String(a.meaningFill[id] || "").trim(); }).length;
    } else if (sec.id === "translation") {
      done = String(a.translation || "").trim() ? 1 : 0;
    }
    return { done: done, total: countOf(sec) };
  }

  function plannedCount(secId) {
    switch (secId) {
      case "listening": return DRAW.listenClips * LISTEN_PER_CLIP;
      case "match": return 10;
      case "reading": return DRAW.reading;
      case "cloze": return 8;
      case "bankFill": return DRAW.bankFill;
      case "wordForm": return DRAW.wordForm;
      case "meaningFill": return DRAW.meaningFill;
      case "translation": return DRAW.translation;
    }
    return 0;
  }

  function totalQuestions() {
    var t = 0;
    activeSections().forEach(function (s) { t += countOf(s); });
    return t;
  }

  /* ------------------------------------------------------------------ *
   *  判分
   * ------------------------------------------------------------------ */
  function gradeAll() {
    var p = state.paper;
    var res = { sections: [], total: 0, max: 0, details: {}, groups: {} };
    var all = {};
    if (!p) return res;

    // 听力
    var gotL = 0, rightL = 0, detL = [];
    listenQuestions().forEach(function (q) {
      var mine = state.answers.listening[q.id];
      if (q.type === "multi") {
        var ans = (q.answer || []).slice().sort();
        var chosen = Array.isArray(mine) ? mine.slice().sort() : [];
        var hits = chosen.filter(function (k) { return ans.indexOf(k) >= 0; }).length;
        var wrong = chosen.filter(function (k) { return ans.indexOf(k) < 0; }).length;
        var raw = Math.max(0, hits - wrong) / Math.max(1, ans.length);
        var pts = Math.round(LISTEN_PTS * raw * 100) / 100;
        gotL += pts;
        if (raw === 1) rightL++;
        detL.push({ id: q.id, mine: chosen, right: ans, ok: raw === 1, pts: pts, multi: true });
      } else {
        var m = mine || "";
        var ok = m === q.answer;
        if (ok) { gotL += LISTEN_PTS; rightL++; }
        detL.push({ id: q.id, mine: m, right: q.answer, ok: ok, pts: ok ? LISTEN_PTS : 0 });
      }
    });
    all.listening = { got: Math.round(gotL * 10) / 10, max: 100, right: rightL, count: countOf({ id: "listening" }), group: "listen" };
    res.details.listening = detL;

    // 长篇阅读
    var key1 = (D.longReading.sets[p.setKey] || {}).answers || {};
    var ok1 = 0, det1 = [];
    ((D.longReading.sets[p.setKey] || {}).statements || []).forEach(function (st) {
      var mine = norm(state.answers.match[st.num]);
      var right = norm(key1[st.num]);
      var ok = !!mine && mine === right;
      if (ok) ok1++;
      det1.push({ num: st.num, mine: mine, right: right, ok: ok });
    });
    all.match = { got: ok1 * 2, max: 20, right: ok1, count: det1.length, group: "read" };
    res.details.match = det1;

    // 阅读理解
    var ok2 = 0, det2 = [];
    p.readingIds.forEach(function (id) {
      var q = byId(D.reading.items, id); if (!q) return;
      var mine = (state.answers.reading[id] || "").toUpperCase();
      var right = (q.answer || "").toUpperCase();
      var ok = mine === right;
      if (ok) ok2++;
      det2.push({ id: id, mine: mine, right: right, ok: ok });
    });
    all.reading = { got: ok2 * 2, max: 20, right: ok2, count: det2.length, group: "read" };
    res.details.reading = det2;

    // 完形
    var cl = byId(D.cloze.items, p.clozeId) || { answers: {} };
    var cAns = cl.answers || {};
    var ok3 = 0, det3 = [];
    Object.keys(cAns).forEach(function (k) {
      var mine = (state.answers.cloze[k] || "").toUpperCase();
      var right = String(cAns[k]).toUpperCase();
      var ok = mine === right;
      if (ok) ok3++;
      det3.push({ k: k, mine: mine, right: right, ok: ok });
    });
    all.cloze = { got: ok3, max: 8, right: ok3, count: det3.length, group: "read" };
    res.details.cloze = det3;

    // 选词（字母→词再比对）
    var bankMap = {};
    (p.bankFillBank || []).forEach(function (b) { bankMap[b.letter] = b.word; });
    var ok4 = 0, det4 = [];
    p.bankFillIds.forEach(function (id) {
      var it = byId(D.bankFill.items, id); if (!it) return;
      var mineL = (state.answers.bankFill[id] || "").toUpperCase();
      var mineW = mineL ? norm(bankMap[mineL] || "") : "";
      var ok = !!mineW && mineW === norm(it.answer);
      if (ok) ok4++;
      det4.push({ id: id, mine: mineL, mineWord: mineW, right: norm(it.answer), ok: ok });
    });
    all.bankFill = { got: ok4, max: 10, right: ok4, count: det4.length, group: "read" };
    res.details.bankFill = det4;

    // 词形
    var ok5 = 0, det5 = [];
    p.wordFormIds.forEach(function (id) {
      var it = byId(D.wordForm.items, id); if (!it) return;
      var mine = norm(state.answers.wordForm[id]);
      var right = norm(it.answer);
      var ok = !!mine && mine === right;
      if (ok) ok5++;
      det5.push({ id: id, mine: mine, right: right, ok: ok });
    });
    all.wordForm = { got: ok5, max: 10, right: ok5, count: det5.length, group: "read" };
    res.details.wordForm = det5;

    // 词意
    var ok6 = 0, det6 = [];
    p.meaningIds.forEach(function (id) {
      var it = byId(D.meaningFill.items, id); if (!it) return;
      var mine = norm(state.answers.meaningFill[id]);
      var right = norm(it.answer);
      var ok = !!mine && mine === right;
      if (ok) ok6++;
      det6.push({ id: id, mine: mine, right: right, ok: ok });
    });
    all.meaningFill = { got: ok6, max: 17, right: ok6, count: det6.length, group: "read" };
    res.details.meaningFill = det6;

    // 翻译（自评）
    all.translation = { got: state.selfScore == null ? 0 : state.selfScore, max: 15, right: -1, count: 1, group: "read", self: true };

    res.groups = { listen: { got: 0, max: 0 }, read: { got: 0, max: 0 } };
    activeSections().forEach(function (sec) {
      var r = all[sec.id];
      if (!r) return;
      res.sections.push({ id: sec.id, got: r.got, max: r.max, right: r.right, count: r.count, self: r.self });
      res.total += r.got; res.max += r.max;
      res.groups[r.group].got += r.got;
      res.groups[r.group].max += r.max;
    });
    res.total = Math.round(res.total * 10) / 10;
    res.groups.listen.got = Math.round(res.groups.listen.got * 10) / 10;
    res.groups.read.got = Math.round(res.groups.read.got * 10) / 10;
    return res;
  }

  function keywordHint(text) {
    var t = byId(D.translation.items, (state.paper || {}).transId) || {};
    var kw = t.keywords || [];
    var n = norm(text);
    var hit = kw.filter(function (k) { return n.indexOf(norm(k)) >= 0; });
    return { hit: hit, total: kw.length };
  }

  /* ------------------------------------------------------------------ *
   *  计时
   * ------------------------------------------------------------------ */
  var timerHandle = null;
  function startTimerLoop() {
    if (timerHandle) clearInterval(timerHandle);
    timerHandle = setInterval(tick, 250);
    tick();
  }
  function stopTimerLoop() { if (timerHandle) { clearInterval(timerHandle); timerHandle = null; } }
  function tick() {
    if (!state || state.phase !== "exam") return;
    var el = $("#timer");
    if (!state.timerOn) { el.textContent = "不限时"; el.className = "timer"; return; }
    var left = state.remaining - (Date.now() - state.lastTick);
    if (left <= 0) {
      state.remaining = 0;
      el.textContent = "00:00";
      el.className = "timer danger";
      doSubmit(true);
      return;
    }
    el.textContent = fmtClock(left);
    el.className = "timer" + (left < 5 * 60000 ? " danger" : left < 15 * 60000 ? " warn" : "");
  }

  /* ------------------------------------------------------------------ *
   *  侧栏
   * ------------------------------------------------------------------ */
  function renderSide() {
    var wrap = document.createElement("aside");
    wrap.className = "side";
    var totalDone = 0, totalAll = 0;
    var list = activeSections();
    var items = list.map(function (sec, i) {
      var p = sectionProgress(sec);
      totalDone += p.done; totalAll += p.total;
      var active = state.section === i;
      var cls = "nav-btn" + (active ? " active" : "") + (p.total && p.done === p.total ? " done" : "");
      return '<button type="button" class="' + cls + '" data-act="go" data-sec="' + i + '">' +
        '<span class="idx">' + (i + 1) + '</span>' +
        '<span class="lbl" title="' + esc(sec.name) + '">' + esc(sec.short) + '</span>' +
        '<span class="mark">' + p.done + '/' + p.total + '</span>' +
        '</button>';
    }).join("");
    wrap.innerHTML =
      '<h3>板块导航</h3>' +
      '<nav class="nav">' + items + '</nav>' +
      '<div class="side-foot"><span>总进度</span><b>' + totalDone + ' / ' + totalAll + '</b></div>';
    return wrap;
  }

  /* ------------------------------------------------------------------ *
   *  开始页
   * ------------------------------------------------------------------ */
  function renderStart() {
    var sets = (D.longReading && D.longReading.sets) || {};
    var poolSizes = {
      listenClips: ((D.listening && D.listening.clips) || []).length,
      reading: ((D.reading && D.reading.items) || []).length,
      cloze: ((D.cloze && D.cloze.items) || []).length,
      bankFill: ((D.bankFill && D.bankFill.items) || []).length,
      wordForm: ((D.wordForm && D.wordForm.items) || []).length,
      meaningFill: ((D.meaningFill && D.meaningFill.items) || []).length,
      translation: ((D.translation && D.translation.items) || []).length,
      match: Object.keys(sets).length
    };

    var list = activeSections();
    var specRows = list.map(function (s, i) {
      var drawTxt = "";
      if (s.id === "listening") drawTxt = "抽 " + DRAW.listenClips + " 段 × 4 题";
      else if (s.id === "match") drawTxt = "抽 1 套 × 10 题";
      else if (s.id === "cloze") drawTxt = "抽 1 篇 × 8 空";
      else if (s.id === "reading") drawTxt = "抽 " + DRAW.reading + " 题";
      else if (s.id === "bankFill") drawTxt = "抽 " + DRAW.bankFill + " 题";
      else if (s.id === "wordForm") drawTxt = "抽 " + DRAW.wordForm + " 题";
      else if (s.id === "meaningFill") drawTxt = "抽 " + DRAW.meaningFill + " 题";
      else drawTxt = "抽 1 篇";
      return '<div class="row"><span class="nm">' + (i + 1) + '. ' + esc(s.name) + '</span>' +
        '<span class="ct">' + drawTxt + '</span>' +
        '<span class="pc">' + s.pts + ' 分</span></div>';
    }).join("");
    var totalPts = 0, plannedQ = 0;
    list.forEach(function (s) { totalPts += s.pts; plannedQ += plannedCount(s.id); });
    specRows += '<div class="row total"><span class="nm">合计</span><span class="ct">' + plannedQ +
      ' 题</span><span class="pc">' + totalPts + ' 分</span></div>';

    function ptsOf(scope) {
      var t = 0;
      SECTIONS.forEach(function (s) {
        if (scope === "all" || (scope === "listen" ? s.group === "listen" : s.group === "read")) t += s.pts;
      });
      return t;
    }
    var scopeOpts = [
      { v: "all", t: "听力 + 读写（" + ptsOf("all") + " 分）" },
      { v: "listen", t: "只做听力（" + ptsOf("listen") + " 分）" },
      { v: "read", t: "只做读写（" + ptsOf("read") + " 分）" }
    ].map(function (o) {
      return '<option value="' + o.v + '"' + (o.v === (state.scope || "all") ? " selected" : "") + '>' + o.t + '</option>';
    }).join("");

    var saved = load();
    var resumeBar = "";
    if (saved && saved.phase === "exam" && saved.answers) {
      resumeBar = '<div class="resume-bar"><span>检测到上次未交卷的作答记录（' +
        new Date(saved.savedAt || Date.now()).toLocaleString("zh-CN") + '），可继续作答。</span>' +
        '<button class="btn sm" data-act="resume">继续上次考试</button>' +
        '<button class="btn sm ghost" data-act="discard">放弃记录</button></div>';
    }

    return '<div class="start">' +
      '<div class="hero">' +
      '<div class="hero-top">' +
      '<h1>大学英语机考 · 网络模拟测试</h1>' +
      '<div class="sub">听说教程 Session 1.1–2.4 听力　+　读写教程 Units 1–6 Passage A / B　·　每次随机组卷</div>' +
      '</div>' +
      '<div class="hero-body">' +
      resumeBar +
      '<div class="spec">' + specRows + '</div>' +
      '<div class="opts-row">' +
      '<div class="field"><label>考试范围</label><select id="sel-scope">' + scopeOpts + '</select></div>' +
      '<div class="field"><label>考试时长（分钟）</label><input type="number" id="inp-dur" min="10" max="400" step="5" value="' + state.duration + '"></div>' +
      '<div class="field"><label>计时</label><select id="sel-timer">' +
      '<option value="1"' + (state.timerOn ? " selected" : "") + '>开启计时（到点自动交卷）</option>' +
      '<option value="0"' + (!state.timerOn ? " selected" : "") + '>不限时（自主练习）</option>' +
      '</select></div>' +
      '</div>' +
      '<div class="actions">' +
      '<button class="btn primary" data-act="begin" style="padding:10px 26px;font-size:15px">开始考试（随机组卷）</button>' +
      '<span class="note" style="margin:0">作答自动保存在本机浏览器，刷新或死机后可从「恢复考试」继续。</span>' +
      '</div>' +
      '<div class="note">' +
      '<b>每次开考都会从题库重新随机抽题</b>，题池覆盖全部考点：听力 ' + poolSizes.listenClips + ' 段音频、完形 ' +
      poolSizes.cloze + ' 篇课文摘要、阅读理解 ' + poolSizes.reading + ' 题（覆盖 12 篇课文）、长篇阅读 ' +
      poolSizes.match + ' 套 CET-4 真题、选词 ' + poolSizes.bankFill + ' 题、词形 ' + poolSizes.wordForm +
      ' 题、词意 ' + poolSizes.meaningFill + ' 题、翻译 ' + poolSizes.translation + ' 篇。<br>' +
      '听力为原始 MP3；多选按比例给分；交卷后逐题给出解析、听力原文与阅读定位句。' +
      '</div>' +
      '</div></div></div>';
  }

  /* ------------------------------------------------------------------ *
   *  各板块
   * ------------------------------------------------------------------ */
  function secById(id) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].id === id) return SECTIONS[i];
    return SECTIONS[0];
  }
  function secHeader(sec) {
    var p = sectionProgress(sec);
    var no = activeSections().indexOf(sec) + 1;
    return '<div class="sec-head">' +
      '<div class="no">' + no + '</div>' +
      '<div><h2>' + esc(sec.name) + '</h2>' +
      '<div class="meta">共 ' + p.total + ' 题　·　已完成 ' + p.done + ' / ' + p.total + '</div></div>' +
      '<div class="pts"><b>' + sec.pts + '</b>分</div>' +
      '</div>';
  }

  function letterRow(role, qid, cur, maxLetter) {
    var out = [];
    for (var i = 0; i < maxLetter; i++) {
      var L = String.fromCharCode(65 + i);
      out.push('<button type="button" class="' + (cur === L ? "on" : "") +
        '" data-act="pick" data-role="' + role + '" data-q="' + qid + '" data-letter="' + L + '">' + L + '</button>');
    }
    if (cur) out.push('<button type="button" class="rm" data-act="pick" data-role="' + role + '" data-q="' + qid + '" data-letter="">×</button>');
    return '<div class="letter-row">' + out.join("") + '</div>';
  }

  /* --- 听力 --- */
  function secListening() {
    var sec = secById("listening");
    var cs = clips();
    var nSingle = 0, nMulti = 0;
    listenQuestions().forEach(function (q) { if (q.type === "multi") nMulti++; else nSingle++; });

    var seq = 0;
    var html = cs.map(function (c, ci) {
      var qs = (c.questions || []).map(function (q) {
        seq++;
        var isMulti = q.type === "multi";
        var cur = state.answers.listening[q.id];
        var opts = ["A", "B", "C", "D"].map(function (k) {
          var picked = isMulti ? (Array.isArray(cur) && cur.indexOf(k) >= 0) : cur === k;
          return '<label class="opt' + (picked ? " picked" : "") + '">' +
            '<input type="' + (isMulti ? "checkbox" : "radio") + '" name="lq' + q.id + '" value="' + k + '"' +
            (picked ? " checked" : "") + ' data-act="' + (isMulti ? "optm" : "optl") +
            '" data-q="' + q.id + '" data-k="' + k + '">' +
            '<span class="k">' + k + ')</span><span class="t">' + esc(q.options[k] || "") + '</span></label>';
        }).join("");
        return '<div class="q"><div class="qtext"><span class="n">' + seq + '.</span>' +
          '<span>' + esc(q.stem) + (isMulti ? ' <span class="mtag">多选</span>' : '') + '</span></div>' +
          '<div class="opts">' + opts + '</div></div>';
      }).join("");

      return '<div class="clip">' +
        '<div class="clip-head">' +
        '<span class="clip-no">' + (ci + 1) + '</span>' +
        '<div class="clip-title"><b>' + esc(c.title) + '</b>' +
        '<span class="clip-meta">Session ' + esc(c.session) + ' · Activity ' + esc(c.act) + ' · 时长 ' + esc(c.duration) + '</span></div>' +
        '</div>' +
        '<audio class="player" controls preload="metadata" src="' + esc(c.file) + '"></audio>' +
        '<div class="row-list">' + qs + '</div>' +
        '</div>';
    }).join("");

    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> You will hear ' + cs.length + ' recordings. ' +
      'Listen and choose the best answer for each question. Questions marked <span class="mtag">多选</span> have ' +
      '<em>more than one</em> correct choice and score in proportion to what you select.</div>' +
      '<div class="listen-summary">' + cs.length + ' 段音频　·　单选 ' + nSingle + ' 题　·　多选 ' + nMulti +
      ' 题　·　每题 ' + LISTEN_PTS + ' 分，满分 100 分　·　可反复播放</div>' +
      html;
  }

  /* --- 长篇阅读 --- */
  function secMatch() {
    var sec = secById("match");
    var s = D.longReading.sets[state.paper.setKey] || { paragraphs: [], statements: [] };
    var maxLetter = (s.paragraphs || []).length;

    var passage = '<div class="passage"><h4>' + esc(s.title) + '</h4>' +
      (s.paragraphs || []).map(function (p) {
        return '<p><span class="letter">' + esc(p.letter) + ')</span>' + esc(p.text) + '</p>';
      }).join("") + '</div>';

    var sts = (s.statements || []).map(function (st) {
      var cur = state.answers.match[st.num] || "";
      return '<div class="st' + (cur ? " filled" : "") + '">' +
        '<span class="num">' + st.num + '.</span>' +
        '<div class="body">' + esc(st.text) +
        letterRow("match", st.num, cur, maxLetter) + '</div></div>';
    }).join("");

    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> In this section, you are going to read a passage with ten statements attached to it. ' +
      'Each statement contains information given in one of the paragraphs. Identify the paragraph from which the information is derived. ' +
      'You may choose a paragraph more than once.（来源：' + esc(s.label || "") + ' CET-4 真题，共 ' + maxLetter + ' 段）</div>' +
      '<div class="match-grid"><div>' + passage + '</div><div><div class="statements">' + sts + '</div></div></div>';
  }

  /* --- 阅读理解 --- */
  function secReading() {
    var sec = secById("reading");
    var qs = state.paper.readingIds.map(function (id) {
      var q = byId(D.reading.items, id); if (!q) return "";
      var cur = state.answers.reading[id] || "";
      var opts = ["A", "B", "C", "D"].map(function (k) {
        var picked = cur === k;
        return '<label class="opt' + (picked ? " picked" : "") + '">' +
          '<input type="radio" name="rq' + id + '" value="' + k + '"' + (picked ? " checked" : "") +
          ' data-act="opt" data-q="' + id + '" data-k="' + k + '">' +
          '<span class="k">' + k + ')</span><span class="t">' + esc(q.options[k] || "") + '</span></label>';
      }).join("");
      return '<div class="q"><div class="qtext"><span class="n">' + (i + 1) + '</span><span>' + esc(q.question) + '</span></div>' +
        '<div class="opts">' + opts + '</div>' +
        '<div style="padding-left:34px;margin-top:5px;font-size:12px;color:var(--ink-3)">' +
        '（Unit ' + q.unit + ' · Passage ' + q.passage + '　' + esc(q.title || "") + '）</div></div>';
    }).join("");
    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Select the best choice for each of the following questions or unfinished statements based on your understanding of the passages in the textbook.</div>' +
      qs;
  }

  /* --- 完形 --- */
  function closItem() { return byId(D.cloze.items, state.paper.clozeId) || { bank: [], answers: {}, text: "" }; }
  function clozeBlankEl(k) {
    var v = state.answers.cloze[k] || "";
    return '<span class="blank' + (v ? " filled" : " empty") + '" data-act="blank" data-blank="' + k + '" data-role="cloze"' +
      ' data-ph="' + k + '">' + esc(v) + '</span>';
  }
  function secCloze() {
    var sec = secById("cloze");
    var c = closItem();
    var parts = String(c.text || "").split(/(__\d+__)/g).map(function (seg) {
      var m = seg.match(/^__(\d+)__$/);
      return m ? clozeBlankEl(m[1]) : esc(seg);
    }).join("");
    var bank = (c.bank || []).map(function (b) {
      return '<div class="chip" draggable="true" data-act="chip" data-role="cloze" data-letter="' + esc(b.letter) + '">' +
        '<span class="k">' + esc(b.letter) + ')</span><span class="w">' + esc(b.word) + '</span></div>';
    }).join("");
    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Fill in the blanks based on the passage you have read in the textbook. ' +
      'Select one word for each blank from a list of choices given in a word bank following the text. Each choice in the bank is identified by a letter. ' +
      'Drag the letter to the right blank in the left column. You may not use any of the words in the bank more than once.</div>' +
      '<div style="font-size:12.5px;color:var(--ink-3);margin-bottom:10px">课文来源：Unit ' + (c.unit || 1) + ' · ' + esc(c.title || "") + '</div>' +
      '<div class="cloze-text">' + parts + '</div>' +
      '<div class="bank"><div class="bank-title">Word Bank <span class="hint">（点字母选中，再点空格填入；也可直接拖拽）</span></div>' +
      '<div class="words">' + bank + '</div></div>';
  }

  /* --- 选词 --- */
  function secBankFill() {
    var sec = secById("bankFill");
    var items = state.paper.bankFillIds.map(function (id, i) {
      var it = byId(D.bankFill.items, id); if (!it) return "";
      var cur = state.answers.bankFill[id] || "";
      var pieces = String(it.sentence).split(/_{3,}/).map(esc);
      var inner = pieces.length > 1
        ? pieces[0] + '<span class="blank' + (cur ? " filled" : " empty") + '" data-act="blank" data-blank="' + id +
          '" data-role="bankFill" data-ph="—">' + esc(cur) + '</span>' + pieces.slice(1).join("")
        : esc(it.sentence);
      return '<div class="srow"><span class="n">' + (i + 1) + '</span><div class="content">' +
        '<div class="sentence">' + inner + '</div>' +
        (it.def ? '<div class="def">' + esc(it.def) + '</div>' : "") + '</div></div>';
    }).join("");
    var bank = (state.paper.bankFillBank || []).map(function (b) {
      return '<div class="chip" draggable="true" data-act="chip" data-role="bankFill" data-letter="' + esc(b.letter) + '">' +
        '<span class="k">' + esc(b.letter) + ')</span><span class="w">' + esc(b.word) + '</span></div>';
    }).join("");
    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Choose a word from the bank to complete each of the following sentences. ' +
      'Each choice in the bank is identified by a letter. Drag the letter to the right sentence. Each word can be used <em>Only Once</em>.</div>' +
      '<div class="row-list">' + items + '</div>' +
      '<div class="bank"><div class="bank-title">Word Bank <span class="hint">（点字母选中，再点空格填入）</span></div>' +
      '<div class="words">' + bank + '</div></div>';
  }

  /* --- 词形 --- */
  function secWordForm() {
    var sec = secById("wordForm");
    var items = state.paper.wordFormIds.map(function (id, i) {
      var it = byId(D.wordForm.items, id); if (!it) return "";
      var v = state.answers.wordForm[id] || "";
      var pieces = String(it.sentence).split(/_{3,}/).map(esc);
      var inner = pieces.length > 1
        ? pieces[0] + '<input class="inp" data-act="typed" data-role="wordForm" data-q="' + id + '" value="' +
          esc(v) + '" placeholder="改写词形" autocomplete="off" spellcheck="false">' + pieces.slice(1).join("")
        : esc(it.sentence);
      return '<div class="srow"><span class="n">' + (i + 1) + '</span><div class="content">' +
        '<div class="sentence">' + inner + '</div></div></div>';
    }).join("");
    var bank = (state.paper.wordFormBank || []).map(function (b) {
      return '<div class="chip" data-act="hint" data-role="wordForm" data-letter="' + esc(b.letter) + '">' +
        '<span class="k">' + esc(b.letter) + ')</span><span class="w">' + esc(b.word) + '</span></div>';
    }).join("");
    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Choose a word from the bank to complete each of the following sentences. ' +
      '<em>Change the word form when necessary.</em> Each word can be used <em>Only Once</em>.（注意时态、单复数、比较级与词性转换）</div>' +
      '<div class="row-list">' + items + '</div>' +
      '<div class="bank"><div class="bank-title">Word Bank <span class="hint">（原形词，共 ' + (state.paper.wordFormBank || []).length + ' 个）</span></div>' +
      '<div class="words">' + bank + '</div></div>';
  }

  /* --- 词意 --- */
  function secMeaning() {
    var sec = secById("meaningFill");
    var items = state.paper.meaningIds.map(function (id, i) {
      var it = byId(D.meaningFill.items, id); if (!it) return "";
      var v = state.answers.meaningFill[id] || "";
      var inner = esc(it.sentence).replace(/\b([a-zA-Z])_{3,}/g, function (_, ch) {
        return '<input class="inp" data-act="typed" data-role="meaningFill" data-q="' + id + '" value="' + esc(v) +
          '" placeholder="' + ch + '______" autocomplete="off" spellcheck="false" style="width:158px">';
      });
      return '<div class="srow"><span class="n">' + (i + 1) + '</span><div class="content">' +
        '<div class="sentence">' + inner + '</div></div></div>';
    }).join("");
    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Fill in each blank with the appropriate form of a word you have learned from the textbook. ' +
      'The first letter of the word and its meaning are given.（首字母已给出，作答时须把首字母一并写出，填完整单词）</div>' +
      '<div class="row-list">' + items + '</div>';
  }

  /* --- 翻译 --- */
  function secTrans() {
    var sec = secById("translation");
    var t = byId(D.translation.items, state.paper.transId) || {};
    var v = state.answers.translation || "";
    var zhCount = (String(t.zh || "").match(/[\u4e00-\u9fff]/g) || []).length;
    var enCount = (v.trim() ? v.trim().split(/\s+/).length : 0);
    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Translate the following paragraph into English. 段落汉译英，约 ' + zhCount + ' 汉字。</div>' +
      '<div class="trans-zh">' + esc(t.zh) + '</div>' +
      '<textarea class="trans" id="trans-box" data-act="trans" placeholder="请在此输入英文译文……" spellcheck="false">' + esc(v) + '</textarea>' +
      '<div class="trans-foot"><span>已输入 <b class="count" id="trans-count">' + enCount + '</b> 词</span>' +
      '<span>·</span><span>参考词数 120–170</span>' +
      '<span style="margin-left:auto">交卷后可与参考译文对照自评</span></div>';
  }

  function renderSection() {
    var list = activeSections();
    var sec = list[state.section] || list[0];
    var body;
    switch (sec.id) {
      case "listening": body = secListening(); break;
      case "match": body = secMatch(); break;
      case "reading": body = secReading(); break;
      case "cloze": body = secCloze(); break;
      case "bankFill": body = secBankFill(); break;
      case "wordForm": body = secWordForm(); break;
      case "meaningFill": body = secMeaning(); break;
      default: body = secTrans();
    }
    var foot = '<div class="footnav">' +
      '<button class="btn" data-act="prev"' + (state.section === 0 ? " disabled" : "") + '>← 上一部分</button>' +
      '<span class="pos">第 ' + (state.section + 1) + ' / ' + list.length + ' 部分</span>' +
      '<div class="spacer"></div>' +
      (state.section === list.length - 1
        ? '<button class="btn primary" data-act="submit">交卷并批改</button>'
        : '<button class="btn primary" data-act="next">下一部分 →</button>') +
      '</div>';
    return '<div class="card">' + body + foot + '</div>';
  }

  /* ------------------------------------------------------------------ *
   *  渲染入口
   * ------------------------------------------------------------------ */
  function render() {
    var root = $("#root");

    if (state.phase === "start") {
      root.innerHTML = renderStart();
      $("#btn-submit").classList.add("hidden");
      $("#timer").classList.add("hidden");
      $("#btn-pause").classList.add("hidden");
      return;
    }

    if (state.phase === "exam") {
      $("#btn-submit").classList.remove("hidden");
      $("#btn-pause").classList.remove("hidden");
      $("#timer").classList.remove("hidden");
      var shell = document.createElement("div");
      shell.className = "shell";
      shell.appendChild(renderSide());
      var main = document.createElement("div");
      main.className = "main";
      main.innerHTML = renderSection();
      shell.appendChild(main);
      root.innerHTML = "";
      root.appendChild(shell);
      window.scrollTo(0, 0);
      tick();
      return;
    }

    renderResult(root);
    $("#btn-submit").classList.add("hidden");
    $("#btn-pause").classList.add("hidden");
    $("#timer").classList.add("hidden");
  }

  /* ------------------------------------------------------------------ *
   *  成绩单 + 复盘
   * ------------------------------------------------------------------ */
  function badge(ok, self) {
    if (self) return '<span class="badge self">自评</span>';
    return ok ? '<span class="badge ok">正确</span>' : '<span class="badge no">错误</span>';
  }

  function renderResult(root) {
    var res = gradeAll();
    var pct = res.max ? Math.round(res.total / res.max * 100) : 0;
    var pass = pct >= 60;
    var usedMin = Math.max(1, Math.round((state.usedMs || 0) / 60000));
    var R = 52, C = 2 * Math.PI * R;
    var dash = C * Math.min(1, res.max ? res.total / res.max : 0);
    var g = res.groups;

    var rows = res.sections.map(function (s) {
      var def = secById(s.id);
      var ratio = s.max ? s.got / s.max : 0;
      return '<tr' + (ratio < 0.6 ? ' class="weak"' : '') + '>' +
        '<td>' + (activeSections().indexOf(def) + 1) + '. ' + esc(def.name) +
        (s.self ? '<span style="font-size:11px;color:var(--warn)">（自评）</span>' : '') + '</td>' +
        '<td class="n">' + (s.right >= 0 ? s.right + ' / ' + s.count : '—') + '</td>' +
        '<td class="n"><b>' + s.got + '</b> / ' + s.max + '</td>' +
        '<td style="width:130px"><div class="bar"><i style="width:' + Math.round(ratio * 100) + '%"></i></div></td>' +
        '</tr>';
    }).join("");

    var groupLine = [];
    if (g.listen.max) groupLine.push('听力 <b>' + g.listen.got + ' / ' + g.listen.max + '</b>');
    if (g.read.max) groupLine.push('读写 <b>' + g.read.got + ' / ' + g.read.max + '</b>');

    var reviewHtml = activeSections().map(function (sec) {
      return '<div class="card" id="rev-' + sec.id + '">' +
        '<div class="sec-head"><div class="no">' + (activeSections().indexOf(sec) + 1) + '</div>' +
        '<div><h2>' + esc(sec.name) + ' · 解析</h2><div class="meta">共 ' + countOf(sec) + ' 题 / 满分 ' + sec.pts + ' 分</div></div></div>' +
        reviewSection(sec) + '</div>';
    }).join("");

    var html = '<div class="shell" style="grid-template-columns:minmax(0,1fr)">' +
      '<div class="main">' +
      '<div class="card">' +
      '<div class="result-head">' +
      '<div class="score-ring"><svg width="118" height="118" viewBox="0 0 118 118">' +
      '<circle cx="59" cy="59" r="' + R + '" fill="none" stroke="#eef0f4" stroke-width="9"/>' +
      '<circle cx="59" cy="59" r="' + R + '" fill="none" stroke="' + (pass ? "#17803d" : "#c0392b") + '" stroke-width="9" ' +
      'stroke-linecap="round" stroke-dasharray="' + dash.toFixed(1) + ' ' + C.toFixed(1) + '"/>' +
      '</svg><div class="val">' + res.total + '<small>/' + res.max + '</small></div></div>' +
      '<div><div class="grade ' + (pass ? "pass" : "fail") + '">' + (pass ? "通过" : "未通过") + '　（' + pct + ' 分）</div>' +
      '<div class="summary">' + groupLine.join('　·　') + '<br>答题用时 ' + usedMin + ' 分钟　·　长篇阅读：' +
      esc((D.longReading.sets[state.paper.setKey] || {}).label || "") + '　·　及格线 60%</div></div>' +
      '<div class="spacer" style="flex:1"></div>' +
      '<button class="btn" data-act="restart">重新组卷</button>' +
      '<button class="btn" data-act="print">打印 / 导出 PDF</button>' +
      '</div>' +
      '<table class="score"><thead><tr><th>板块</th><th class="n">正确</th><th class="n">得分</th><th>得分率</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<div style="margin-top:18px;padding:13px 16px;background:#f8f9fc;border-radius:9px;font-size:13px;color:var(--ink-2);line-height:1.8">' +
      '<b>汉译英自评</b>：下方「段落汉译英」解析中给出了参考译文与参考要点词，请按内容完整、语法正确、表达地道自行打分（0–15 分）。' +
      '当前计入：<b>' + (state.selfScore == null ? "未评分（按 0 分计）" : state.selfScore + " 分") + '</b>' +
      '</div></div>' +
      reviewHtml +
      '</div></div>';

    root.innerHTML = html;
  }

  function reviewSection(sec) {
    var res = gradeAll();
    var det = res.details[sec.id] || [];

    if (sec.id === "listening") {
      var seqN = 0;
      var blocks = clips().map(function (c, ci) {
        var qs = (c.questions || []).map(function (q) {
          seqN++;
          var d = det.filter(function (x) { return x.id === q.id; })[0] || { mine: "", right: q.answer, ok: false, multi: q.type === "multi" };
          var mine = d.multi ? (Array.isArray(d.mine) ? d.mine : []) : (d.mine || "");
          var mineTxt = d.multi ? (mine.length ? mine.join(",") : "未答") : (mine || "未答");
          var rightTxt = Array.isArray(d.right) ? d.right.join(",") : d.right;
          var opts = ["A", "B", "C", "D"].map(function (k) {
            var cls = "";
            var isRight = d.multi ? d.right.indexOf(k) >= 0 : k === d.right;
            var isMine = d.multi ? mine.indexOf(k) >= 0 : k === mine;
            if (isRight) cls = " color:var(--ok);font-weight:700";
            else if (isMine) cls = " color:var(--bad);text-decoration:line-through";
            return '<div style="' + cls + '">' + k + ') ' + esc(q.options[k] || "") + '</div>';
          }).join("");
          return '<div class="review-q"><div class="head"><span class="n">' + seqN + '.</span>' +
            '<span style="flex:1">' + esc(q.stem) + (d.multi ? ' <span class="mtag">多选</span>' : '') + '</span>' + badge(d.ok) + '</div>' +
            '<div class="opts" style="padding-left:35px;margin-top:8px;font-family:var(--serif-en);font-size:14px;gap:2px">' + opts + '</div>' +
            '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + esc(mineTxt) + '</b></span>' +
            '<span>正确答案：<b class="ok">' + esc(rightTxt) + '</b></span>' +
            (d.multi ? '<span>得分 ' + d.pts + ' / ' + LISTEN_PTS + '</span>' : '') + '</div>' +
            (q.evidence ? '<div class="evidence">' + esc(q.evidence) + '</div>' : "") +
            (q.explain ? '<div class="explain"><b>解析：</b>' + esc(q.explain) + '</div>' : "") +
            '</div>';
        }).join("");
        return '<div class="review-clip" style="margin:26px 0 0;padding-top:2px">' +
          '<div class="clip-head"><span class="clip-no">' + (ci + 1) + '</span>' +
          '<div class="clip-title"><b>' + esc(c.title) + '</b><span class="clip-meta">Session ' + esc(c.session) +
          ' · Activity ' + esc(c.act) + ' · ' + esc(c.duration) + '</span></div></div>' +
          qs +
          '<details class="transcript"><summary>查看本段听力原文与译文</summary>' +
          '<div class="tr-en">' + esc(c.transcript) + '</div>' +
          '<div class="tr-zh">' + esc(c.translation) + '</div></details>' +
          '</div>';
      }).join("");
      return blocks;
    }

    if (sec.id === "match") {
      var s = D.longReading.sets[state.paper.setKey] || {};
      var ans = s.answers || {};
      return (s.statements || []).map(function (st, i) {
        var d = det[i] || {};
        var exp = (s.notes && s.notes[st.num]) || "";
        return '<div class="review-q"><div class="head"><span class="n">' + st.num + '.</span>' +
          '<span style="flex:1">' + esc(st.text) + '</span>' + badge(d.ok) + '</div>' +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + (d.mine ? d.mine.toUpperCase() : "未答") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + (ans[st.num] || "?") + '</b></span></div>' +
          (exp ? '<div class="evidence">' + esc(exp) + '</div>' : "") +
          '</div>';
      }).join("");
    }

    if (sec.id === "reading") {
      return state.paper.readingIds.map(function (id, i) {
        var q = byId(D.reading.items, id) || {};
        var d = det[i] || {};
        var opts = ["A", "B", "C", "D"].map(function (k) {
          var cls = "";
          if (k === d.right) cls = " color:var(--ok);font-weight:700";
          else if (k === d.mine && !d.ok) cls = " color:var(--bad);text-decoration:line-through";
          return '<div style="' + cls + '">' + k + ') ' + esc((q.options || {})[k] || "") + '</div>';
        }).join("");
        return '<div class="review-q"><div class="head"><span class="n">' + (i + 1) + '</span>' +
          '<span style="flex:1">' + esc(q.question) + '</span>' + badge(d.ok) + '</div>' +
          '<div class="opts" style="padding-left:35px;margin-top:8px;font-family:var(--serif-en);font-size:14px;gap:2px">' + opts + '</div>' +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + (d.mine || "未答") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + d.right + '</b></span>' +
          '<span>Unit ' + q.unit + ' · Passage ' + q.passage + '</span></div>' +
          (q.evidence ? '<div class="evidence">' + esc(q.evidence) + '</div>' : "") +
          (q.explain ? '<div class="explain"><b>解析：</b>' + esc(q.explain) + '</div>' : "") +
          '</div>';
      }).join("");
    }

    if (sec.id === "cloze") {
      var c = closItem();
      var textHtml = String(c.text || "").split(/(__\d+__)/g).map(function (seg) {
        var m = seg.match(/^__(\d+)__$/);
        if (!m) return esc(seg);
        var d = det.filter(function (x) { return x.k === m[1]; })[0] || {};
        var word = ((c.bank || []).filter(function (b) { return b.letter === d.right; })[0] || {}).word || "";
        return '<span class="blank ' + (d.ok ? "correct" : "wrong") + '">' + esc(d.right) + '</span>' +
          '<span style="font-size:11px;color:var(--ink-3)">' + esc(word) + '</span>';
      }).join("");
      var expList = det.map(function (d) {
        return '<div style="font-size:13px;color:var(--ink-2);margin:3px 0"><b>' + d.k + ')</b> ' +
          (c.answers || {})[d.k] + " — " + esc((c.explain || {})[d.k] || "") + '</div>';
      }).join("");
      return '<div class="cloze-text" style="font-size:14.5px;line-height:2.4">' + textHtml + '</div>' +
        '<div class="explain" style="margin-left:0;margin-top:12px"><b>逐空解析：</b></div>' + expList;
    }

    if (sec.id === "bankFill") {
      var bankMap = {};
      (state.paper.bankFillBank || []).forEach(function (b) { bankMap[b.letter] = b.word; });
      return state.paper.bankFillIds.map(function (id, i) {
        var it = byId(D.bankFill.items, id) || {};
        var d = det[i] || {};
        var pieces = String(it.sentence || "").split(/_{3,}/).map(esc);
        var filled = pieces.length > 1
          ? pieces[0] + '<b style="color:' + (d.ok ? "var(--ok)" : "var(--bad)") + ';font-family:var(--mono)">' +
            esc(d.mineWord || d.mine || "____") + '</b>' + pieces.slice(1).join("")
          : esc(it.sentence);
        return '<div class="review-q"><div class="head"><span class="n">' + (i + 1) + '</span>' +
          '<span style="flex:1;font-family:var(--serif-en)">' + filled + '</span>' + badge(d.ok) + '</div>' +
          (it.def ? '<div class="explain" style="margin-left:35px;color:var(--ink-3);font-style:italic">' + esc(it.def) + '</div>' : "") +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + esc(d.mineWord || d.mine || "未答") +
          (d.mine && d.mineWord ? "（" + esc(d.mine) + "）" : "") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + esc(it.answer) + '</b></span></div>' +
          (it.explain ? '<div class="explain">' + esc(it.explain) + '</div>' : "") + '</div>';
      }).join("");
    }

    if (sec.id === "wordForm") {
      return state.paper.wordFormIds.map(function (id, i) {
        var it = byId(D.wordForm.items, id) || {};
        var d = det[i] || {};
        return '<div class="review-q"><div class="head"><span class="n">' + (i + 1) + '</span>' +
          '<span style="flex:1;font-family:var(--serif-en)">' + esc(it.sentence) + '</span>' + badge(d.ok) + '</div>' +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + esc(d.mine || "未答") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + esc(it.answer) + '</b></span>' +
          '<span>原形：' + esc(it.hint) + '</span></div>' +
          (it.explain ? '<div class="explain">' + esc(it.explain) + '</div>' : "") + '</div>';
      }).join("");
    }

    if (sec.id === "meaningFill") {
      return state.paper.meaningIds.map(function (id, i) {
        var it = byId(D.meaningFill.items, id) || {};
        var d = det[i] || {};
        return '<div class="review-q"><div class="head"><span class="n">' + (i + 1) + '</span>' +
          '<span style="flex:1;font-family:var(--serif-en)">' + esc(it.sentence) + '</span>' + badge(d.ok) + '</div>' +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + esc(d.mine || "未答") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + esc(it.answer) + '</b></span></div>' +
          (it.explain ? '<div class="explain">' + esc(it.explain) + '</div>' : "") + '</div>';
      }).join("");
    }

    // 翻译
    var t = byId(D.translation.items, state.paper.transId) || {};
    var kh = keywordHint(state.answers.translation || "");
    var kwChips = (t.keywords || []).map(function (k) {
      var hit = kh.hit.indexOf(k) >= 0;
      return '<span style="display:inline-block;padding:2px 9px;margin:2px 4px 2px 0;border-radius:99px;font-size:12.5px;' +
        (hit ? 'background:var(--ok-weak);color:var(--ok)' : 'background:#f1f2f6;color:var(--ink-3)') + '">' + esc(k) + '</span>';
    }).join("");
    return '<div style="font-size:13.5px;color:var(--ink-2);line-height:2;background:#f8f9fc;border-radius:9px;padding:14px 16px">' +
      '<b>题目：</b>' + esc(t.zh) + '</div>' +
      '<div style="margin-top:16px"><b style="font-size:14px">你的译文</b>' +
      '<div style="margin-top:6px;padding:12px 15px;border:1px solid var(--line);border-radius:9px;font-family:var(--serif-en);font-size:14.5px;line-height:1.9;white-space:pre-wrap">' +
      (state.answers.translation ? esc(state.answers.translation) : '<span style="color:var(--ink-3)">（未作答）</span>') + '</div></div>' +
      '<div style="margin-top:16px"><b style="font-size:14px">参考译文</b>' +
      '<div style="margin-top:6px;padding:12px 15px;border:1px solid #cfdcfb;background:var(--accent-weak);border-radius:9px;font-family:var(--serif-en);font-size:14.5px;line-height:1.9">' +
      esc(t.reference) + '</div></div>' +
      '<div style="margin-top:16px"><b style="font-size:14px">参考要点词</b>（' + kh.hit.length + '/' + kh.total + ' 命中，绿色为你的译文中已出现）' +
      '<div style="margin-top:7px">' + kwChips + '</div></div>' +
      '<div style="margin-top:18px;padding:14px 16px;background:var(--warn-weak);border-radius:9px">' +
      '<b style="color:var(--warn)">自评打分（0–15 分）</b>' +
      '<div style="font-size:12.5px;color:var(--ink-2);margin:6px 0 10px;line-height:1.8">' +
      '评分参考：内容完整覆盖原文要点 5 分；语法与时态正确 5 分；用词准确、表达地道（含重点词汇）5 分。</div>' +
      '<div style="display:flex;align-items:center;gap:12px">' +
      '<input type="range" min="0" max="15" step="1" id="self-range" value="' + (state.selfScore == null ? Math.round(kh.total ? 15 * kh.hit.length / kh.total : 0) : state.selfScore) + '" style="flex:1">' +
      '<b id="self-val" style="min-width:52px;text-align:right;font-size:16px;color:var(--warn)">' +
      (state.selfScore == null ? Math.round(kh.total ? 15 * kh.hit.length / kh.total : 0) : state.selfScore) + ' 分</b>' +
      '<button class="btn sm" data-act="confirm-self">确认</button>' +
      '</div></div>';
  }

  /* ------------------------------------------------------------------ *
   *  交互
   * ------------------------------------------------------------------ */
  var selectedChip = null;

  function assign(role, qid, letter) {
    if (role === "match") state.answers.match[qid] = letter;
    else if (role === "cloze") state.answers.cloze[qid] = letter;
    else if (role === "bankFill") state.answers.bankFill[qid] = letter;
    save();
  }
  function currentOf(role, qid) {
    if (role === "match") return state.answers.match[qid];
    if (role === "cloze") return state.answers.cloze[qid];
    return state.answers.bankFill[qid];
  }

  function onPick(role, qid, letter) {
    var cur = currentOf(role, qid);
    assign(role, qid, cur === letter ? "" : letter);
    rerenderMain();
  }

  function onChip(role, letter) {
    if (selectedChip && selectedChip.role === role && selectedChip.letter === letter) selectedChip = null;
    else selectedChip = { role: role, letter: letter };
    $$(".chip").forEach(function (c) {
      c.classList.toggle("sel", !!selectedChip && c.dataset.role === selectedChip.role && c.dataset.letter === selectedChip.letter);
    });
    $$(".blank").forEach(function (b) {
      b.classList.toggle("selected", !!selectedChip && b.dataset.role === selectedChip.role);
    });
  }

  function onBlank(role, qid) {
    if (selectedChip && selectedChip.role === role) {
      assign(role, qid, selectedChip.letter);
      selectedChip = null;
      rerenderMain();
      return;
    }
    var cur = currentOf(role, qid);
    if (cur) { assign(role, qid, ""); rerenderMain(); }
    else toast("先从下方词库点选一个字母");
  }

  function rerenderMain() {
    if (state.phase !== "exam") return;
    var shell = $("#root .shell");
    if (!shell) { render(); return; }
    var y = window.scrollY;
    var main = shell.querySelector(".main");
    main.innerHTML = renderSection();
    var side = shell.querySelector(".side");
    if (side) side.replaceWith(renderSide());
    window.scrollTo(0, y);
  }

  function goSection(i) {
    var list = activeSections();
    if (i < 0 || i >= list.length) return;
    state.section = i;
    save();
    render();
  }

  function beginExam() {
    var scope = ($("#sel-scope") || {}).value || "all";
    var dur = parseInt(($("#inp-dur") || {}).value, 10);
    var timerOn = ($("#sel-timer") || {}).value !== "0";
    if (!(dur >= 5 && dur <= 400)) dur = 120;
    state = blankState();
    state.scope = scope;
    state.duration = dur;
    state.timerOn = timerOn;
    state.paper = buildPaper();
    state.phase = "exam";
    state.section = 0;
    state.startedAt = Date.now();
    state.lastTick = Date.now();
    state.remaining = dur * 60000;
    state.endsAt = state.startedAt + dur * 60000;
    save();
    render();
    startTimerLoop();
    toast("已随机组卷：听力 " + state.paper.listenClipIds.length + " 段 / 阅读 " +
      state.paper.readingIds.length + " 题 / 词意 " + state.paper.meaningIds.length + " 题");
  }

  function resumeExam(saved) {
    state = Object.assign(blankState(), saved);
    state.phase = "exam";
    state.lastTick = Date.now();
    if (!state.remaining && state.endsAt) state.remaining = Math.max(0, state.endsAt - Date.now());
    save();
    render();
    startTimerLoop();
  }

  function doSubmit(auto) {
    if (!state || state.phase !== "exam") return;
    stopTimerLoop();
    var left = state.timerOn && !state.paused
      ? Math.max(0, state.remaining - (Date.now() - state.lastTick))
      : Math.max(0, state.remaining);
    state.usedMs = state.timerOn ? Math.max(0, state.duration * 60000 - left) : (Date.now() - state.startedAt);
    state.phase = "result";
    state.submittedAt = Date.now();
    var kh = keywordHint(state.answers.translation || "");
    if (state.selfScore == null && kh.total) state.selfScore = Math.round(15 * kh.hit.length / kh.total);
    save();
    render();
    window.scrollTo(0, 0);
    toast(auto ? "考试时间已到，自动交卷" : "已交卷");
  }

  /* --- 事件 --- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    var act = t.dataset.act;

    if (act === "go") { goSection(parseInt(t.dataset.sec, 10)); return; }
    if (act === "prev") { goSection(state.section - 1); return; }
    if (act === "next") { goSection(state.section + 1); return; }
    if (act === "begin") { beginExam(); return; }
    if (act === "resume") { var s = load(); if (s && s.phase === "exam") resumeExam(s); return; }
    if (act === "discard") { clearSaved(); render(); toast("已清除本地作答记录"); return; }
    if (act === "pick") { onPick(t.dataset.role, t.dataset.q, t.dataset.letter); return; }
    if (act === "opt") { state.answers.reading[t.dataset.q] = t.dataset.k; save(); rerenderMain(); return; }
    if (act === "optl") { state.answers.listening[t.dataset.q] = t.dataset.k; save(); rerenderMain(); return; }
    if (act === "optm") {
      var qid = t.dataset.q, k = t.dataset.k;
      var arr = state.answers.listening[qid];
      if (!Array.isArray(arr)) arr = [];
      var i = arr.indexOf(k);
      if (i >= 0) arr.splice(i, 1); else arr.push(k);
      arr.sort();
      state.answers.listening[qid] = arr;
      save(); rerenderMain(); return;
    }
    if (act === "chip") { onChip(t.dataset.role, t.dataset.letter); return; }
    if (act === "hint") { toast("原形词：" + t.querySelector(".w").textContent + "（需改词形后再填入）"); return; }
    if (act === "blank") { onBlank(t.dataset.role, t.dataset.blank); return; }
    if (act === "submit") { confirmSubmit(); return; }
    if (act === "restart") { clearSaved(); state = blankState(); stopTimerLoop(); render(); return; }
    if (act === "print") { window.print(); return; }
    if (act === "confirm-self") {
      var r = $("#self-range");
      if (r) { state.selfScore = parseInt(r.value, 10); save(); }
      toast("已记录自评分：" + state.selfScore + " 分");
      render();
      return;
    }
  });

  document.addEventListener("dragstart", function (e) {
    var chip = e.target.closest(".chip[draggable]");
    if (!chip) return;
    e.dataTransfer.setData("text/plain", chip.dataset.letter + "|" + chip.dataset.role);
    e.dataTransfer.effectAllowed = "copy";
  });
  document.addEventListener("dragover", function (e) {
    if (e.target.closest(".blank")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
  });
  document.addEventListener("drop", function (e) {
    var b = e.target.closest(".blank");
    if (!b) return;
    e.preventDefault();
    var parts = (e.dataTransfer.getData("text/plain") || "").split("|");
    if (parts.length === 2 && parts[1] === b.dataset.role) {
      assign(b.dataset.role, b.dataset.blank, parts[0]);
      selectedChip = null;
      rerenderMain();
    }
  });

  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.act === "typed") {
      state.answers[t.dataset.role][t.dataset.q] = t.value;
      saveDebounced();
      return;
    }
    if (t.id === "trans-box") {
      state.answers.translation = t.value;
      var c = $("#trans-count");
      if (c) c.textContent = t.value.trim() ? t.value.trim().split(/\s+/).length : 0;
      saveDebounced();
      return;
    }
    if (t.id === "self-range") {
      var v = $("#self-val");
      if (v) v.textContent = t.value + " 分";
    }
  });

  var saveTimer = null;
  function saveDebounced() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      selectedChip = null;
      $$(".chip.sel").forEach(function (c) { c.classList.remove("sel"); });
    }
  });

  function confirmSubmit() {
    var unanswered = 0;
    activeSections().forEach(function (sec) { var p = sectionProgress(sec); unanswered += (p.total - p.done); });
    $("#modal-host").innerHTML = '<div class="mask" id="mask"><div class="modal">' +
      '<h3>确认交卷？</h3><p>仍有 <b style="color:var(--bad)">' + unanswered + '</b> 道题未作答。' +
      '交卷后将进入批改与解析页面，无法再修改答案。建议先检查一遍再提交。</p>' +
      '<div class="acts"><button class="btn" data-act="close-modal">继续作答</button>' +
      '<button class="btn primary" data-act="really-submit">确认交卷</button></div></div></div>';
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    if (t.dataset.act === "close-modal") { $("#modal-host").innerHTML = ""; }
    if (t.dataset.act === "really-submit") { $("#modal-host").innerHTML = ""; doSubmit(false); }
  });

  /* ------------------------------------------------------------------ *
   *  启动
   * ------------------------------------------------------------------ */
  function boot() {
    state = blankState();
    $("#btn-submit").addEventListener("click", function () {
      if (state.phase === "exam") confirmSubmit();
    });
    $("#btn-pause").addEventListener("click", function () {
      var btn = $("#btn-pause");
      if (state.phase !== "exam" || !state.timerOn) return;
      if (state.paused) {
        state.lastTick = Date.now(); state.paused = false; btn.textContent = "暂停"; startTimerLoop();
      } else {
        state.remaining = state.remaining - (Date.now() - state.lastTick);
        state.paused = true; btn.textContent = "继续"; stopTimerLoop(); toast("已暂停计时");
      }
      save();
    });
    render();

    var saved = load();
    if (saved && saved.phase === "exam") toast("检测到未交卷的记录，可在开始页选择「继续上次考试」");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

/* 大学英语读写机考 · 网络模拟测试
 * 纯前端、无依赖，支持 file:// 双击打开。
 */
(function () {
  "use strict";

  var D = window.EXAM_DATA || {};
  var STORE_KEY = "cet-mock-exam-v1";

  /* ------------------------------------------------------------------ *
   *  板块定义（与考纲权重一致：20/20/8/10/10/17/15 = 100）
   * ------------------------------------------------------------------ */
  var SECTIONS = [
    { id: "match",      no: 1, name: "长篇阅读（信息匹配）", short: "长篇匹配", pts: 20, count: 10, per: 2,  kind: "match" },
    { id: "reading",    no: 2, name: "课文阅读理解",         short: "阅读理解", pts: 20, count: 10, per: 2,  kind: "mcq" },
    { id: "cloze",      no: 3, name: "课文 summary 完形填空", short: "summary 完形", pts: 8,  count: 8,  per: 1, kind: "cloze" },
    { id: "bankFill",   no: 4, name: "选词填空",             short: "选词填空", pts: 10, count: 10, per: 1,  kind: "bankfill" },
    { id: "wordForm",   no: 5, name: "词形填空",             short: "词形填空", pts: 10, count: 10, per: 1,  kind: "wordform" },
    { id: "meaningFill",no: 6, name: "根据词意填空",         short: "词意填空", pts: 17, count: 17, per: 1,  kind: "meaning" },
    { id: "translation",no: 7, name: "段落汉译英",           short: "汉译英",   pts: 15, count: 1,  per: 15, kind: "trans" }
  ];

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
      answers: { match: {}, reading: {}, cloze: {}, bankFill: {}, wordForm: {}, meaningFill: {}, translation: "" },
      selfScore: null,
      startedAt: 0,
      endsAt: 0,
      remaining: 0,
      setKey: (D.longReading && D.longReading.sets && Object.keys(D.longReading.sets)[0]) || "",
      duration: 90,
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
    } catch (e) { /* ignore quota errors */ }
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function clearSaved() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
  }

  /* ------------------------------------------------------------------ *
   *  计分
   * ------------------------------------------------------------------ */
  function cetAnswers() {
    var s = D.longReading && D.longReading.sets ? D.longReading.sets[state.setKey] : null;
    return (s && s.answers) || {};
  }

  function gradeAll() {
    var res = { sections: [], total: 0, max: 0, details: {} };

    // 1 长篇阅读
    var key1 = cetAnswers(), ok1 = 0, det1 = [];
    (D.longReading.sets[state.setKey].statements || []).forEach(function (st) {
      var mine = norm(state.answers.match[st.num]);
      var right = norm(key1[st.num]);
      var ok = !!mine && mine === right;
      if (ok) ok1++;
      det1.push({ num: st.num, mine: mine, right: right, ok: ok });
    });
    res.sections.push({ id: "match", got: ok1 * 2, max: 20, right: ok1, count: 10 });
    res.details.match = det1;

    // 2 阅读理解
    var ok2 = 0, det2 = [];
    (D.reading || []).forEach(function (q) {
      var mine = (state.answers.reading[q.id] || "").toUpperCase();
      var right = (q.answer || "").toUpperCase();
      var ok = mine === right;
      if (ok) ok2++;
      det2.push({ id: q.id, mine: mine, right: right, ok: ok });
    });
    res.sections.push({ id: "reading", got: ok2 * 2, max: 20, right: ok2, count: 10 });
    res.details.reading = det2;

    // 3 完形
    var ok3 = 0, det3 = [];
    var cAns = (D.cloze && D.cloze.answers) || {};
    Object.keys(cAns).forEach(function (k) {
      var mine = (state.answers.cloze[k] || "").toUpperCase();
      var right = String(cAns[k]).toUpperCase();
      var ok = mine === right;
      if (ok) ok3++;
      det3.push({ k: k, mine: mine, right: right, ok: ok });
    });
    var cTotal = Object.keys(cAns).length;
    res.sections.push({ id: "cloze", got: ok3, max: 8, right: ok3, count: cTotal });
    res.details.cloze = det3;

    // 4 选词
    var bAns = (D.bankFill && D.bankFill.answers) || {};
    var ok4 = 0, det4 = [];
    (D.bankFill.items || []).forEach(function (it) {
      var mine = (state.answers.bankFill[it.id] || "").toUpperCase();
      var right = String(it.answerLetter || it.answer || "").toUpperCase();
      var ok = mine === right;
      if (ok) ok4++;
      det4.push({ id: it.id, mine: mine, right: right, ok: ok });
    });
    res.sections.push({ id: "bankFill", got: ok4, max: 10, right: ok4, count: (D.bankFill.items || []).length });
    res.details.bankFill = det4;

    // 5 词形
    var ok5 = 0, det5 = [];
    (D.wordForm.items || []).forEach(function (it) {
      var mine = norm(state.answers.wordForm[it.id]);
      var right = norm(it.answer);
      var ok = !!mine && mine === right;
      if (ok) ok5++;
      det5.push({ id: it.id, mine: mine, right: right, ok: ok });
    });
    res.sections.push({ id: "wordForm", got: ok5, max: 10, right: ok5, count: (D.wordForm.items || []).length });
    res.details.wordForm = det5;

    // 6 词意
    var ok6 = 0, det6 = [];
    (D.meaningFill.items || []).forEach(function (it) {
      var mine = norm(state.answers.meaningFill[it.id]);
      var right = norm(it.answer);
      var ok = !!mine && mine === right;
      if (ok) ok6++;
      det6.push({ id: it.id, mine: mine, right: right, ok: ok });
    });
    res.sections.push({ id: "meaningFill", got: ok6, max: 17, right: ok6, count: (D.meaningFill.items || []).length });
    res.details.meaningFill = det6;

    // 7 翻译（自评 / 关键词参考分）
    var trans = state.selfScore;
    res.sections.push({ id: "translation", got: trans == null ? 0 : trans, max: 15, right: -1, count: 1, self: true });

    res.sections.forEach(function (s) { res.total += s.got; res.max += s.max; });
    res.total = Math.round(res.total * 10) / 10;
    return res;
  }

  function keywordHint(text) {
    var kw = (D.translation && D.translation.keywords) || [];
    var n = norm(text);
    var hit = kw.filter(function (k) { return n.indexOf(norm(k)) >= 0; });
    return { hit: hit, total: kw.length };
  }

  /* ------------------------------------------------------------------ *
   *  进度
   * ------------------------------------------------------------------ */
  function sectionProgress(sec) {
    var a = state.answers, done = 0, total = sec.count;
    if (sec.id === "match") {
      var sts = (D.longReading.sets[state.setKey].statements || []);
      done = sts.filter(function (s) { return !!a.match[s.num]; }).length;
    } else if (sec.id === "reading") {
      done = (D.reading || []).filter(function (q) { return !!a.reading[q.id]; }).length;
    } else if (sec.id === "cloze") {
      done = Object.keys(a.cloze).filter(function (k) { return !!a.cloze[k]; }).length;
    } else if (sec.id === "bankFill") {
      done = Object.keys(a.bankFill).filter(function (k) { return !!a.bankFill[k]; }).length;
    } else if (sec.id === "wordForm") {
      done = Object.keys(a.wordForm).filter(function (k) { return !!String(a.wordForm[k]).trim(); }).length;
    } else if (sec.id === "meaningFill") {
      done = Object.keys(a.meaningFill).filter(function (k) { return !!String(a.meaningFill[k]).trim(); }).length;
    } else if (sec.id === "translation") {
      done = String(a.translation || "").trim() ? 1 : 0;
    }
    return { done: Math.min(done, total), total: total };
  }

  /* ------------------------------------------------------------------ *
   *  渲染：顶栏 / 侧栏
   * ------------------------------------------------------------------ */
  var timerHandle = null;

  function startTimerLoop() {
    if (timerHandle) clearInterval(timerHandle);
    timerHandle = setInterval(tick, 250);
    tick();
  }
  function stopTimerLoop() {
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
  }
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

  function renderSide() {
    var wrap = document.createElement("aside");
    wrap.className = "side";
    var totalDone = 0, totalAll = 0;
    var items = SECTIONS.map(function (sec) {
      var p = sectionProgress(sec);
      totalDone += p.done; totalAll += p.total;
      var active = state.section === sec.no - 1;
      var cls = "nav-btn" + (active ? " active" : "") + (p.done === p.total ? " done" : "");
      return '<button type="button" class="' + cls + '" data-act="go" data-sec="' + (sec.no - 1) + '">' +
        '<span class="idx">' + sec.no + '</span>' +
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
   *  渲染：开始页
   * ------------------------------------------------------------------ */
  function renderStart() {
    var sets = (D.longReading && D.longReading.sets) || {};
    var setOpts = Object.keys(sets).map(function (k) {
      var s = sets[k];
      return '<option value="' + esc(k) + '"' + (k === state.setKey ? " selected" : "") + '>' +
        esc(s.label + "　" + s.title) + '</option>';
    }).join("");

    var specRows = SECTIONS.map(function (s) {
      return '<div class="row"><span class="nm">' + s.no + '. ' + esc(s.name) + '</span>' +
        '<span class="ct">' + (s.id === "translation" ? "1 题" : s.count + " 题") + '</span>' +
        '<span class="pc">' + s.pts + '%</span></div>';
    }).join("") +
      '<div class="row total"><span class="nm">合计</span><span class="ct">66 题</span><span class="pc">100%</span></div>';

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
      '<h1>大学英语读写 · 机考网络模拟测试</h1>' +
      '<div class="sub">三层次大学英语读写课程　Units 1–6　Passage A / Passage B　（读写部分，暂不含听力）</div>' +
      '</div>' +
      '<div class="hero-body">' +
      resumeBar +
      '<div class="spec">' + specRows + '</div>' +
      '<div class="opts-row">' +
      '<div class="field"><label>长篇阅读真题套卷</label><select id="sel-set">' + setOpts + '</select></div>' +
      '<div class="field"><label>考试时长（分钟）</label><input type="number" id="inp-dur" min="10" max="240" step="5" value="' + state.duration + '"></div>' +
      '<div class="field"><label>计时</label><select id="sel-timer">' +
      '<option value="1"' + (state.timerOn ? " selected" : "") + '>开启计时（到点自动交卷）</option>' +
      '<option value="0"' + (!state.timerOn ? " selected" : "") + '>不限时（自主练习）</option>' +
      '</select></div>' +
      '</div>' +
      '<div class="actions">' +
      '<button class="btn primary" data-act="begin" style="padding:10px 26px;font-size:15px">开始考试</button>' +
      '<span class="note" style="margin:0">作答自动保存在本机浏览器，刷新或死机后可从「恢复考试」继续。</span>' +
      '</div>' +
      '<div class="note">' +
      '说明：① 长篇阅读为 CET-4 真题（段落信息匹配），篇章与课文无关，与考纲一致；② 其余六项均出自课本 Units 1–6 的 Passage A / Passage B；' +
      '③ 答案在交卷后统一批改，可逐题查看解析与原文出处；④ 汉译英为主观题，交卷后按参考译文自评。' +
      '</div>' +
      '</div></div></div>';
  }

  /* ------------------------------------------------------------------ *
   *  渲染：各板块
   * ------------------------------------------------------------------ */
  function secHeader(sec) {
    var p = sectionProgress(sec);
    return '<div class="sec-head">' +
      '<div class="no">' + sec.no + '</div>' +
      '<div><h2>' + esc(sec.name) + '</h2>' +
      '<div class="meta">共 ' + sec.count + ' 题　·　已完成 ' + p.done + ' / ' + p.total + '</div></div>' +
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

  /* --- 1. 长篇阅读 --- */
  function secMatch() {
    var sec = SECTIONS[0];
    var s = D.longReading.sets[state.setKey];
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
      'You may choose a paragraph more than once. Each paragraph is marked with a letter. ' +
      '（来源：' + esc(s.label) + ' CET-4 真题，共 ' + maxLetter + ' 段）</div>' +
      '<div class="match-grid"><div>' + passage + '</div><div><div class="statements">' + sts + '</div></div></div>';
  }

  /* --- 2. 阅读理解 --- */
  function secReading() {
    var sec = SECTIONS[1];
    var qs = (D.reading || []).map(function (q) {
      var cur = state.answers.reading[q.id] || "";
      var opts = ["A", "B", "C", "D"].map(function (k) {
        var picked = cur === k;
        return '<label class="opt' + (picked ? " picked" : "") + '">' +
          '<input type="radio" name="rq' + q.id + '" value="' + k + '"' + (picked ? " checked" : "") +
          ' data-act="opt" data-q="' + q.id + '" data-k="' + k + '">' +
          '<span class="k">' + k + ')</span><span class="t">' + esc(q.options[k] || "") + '</span></label>';
      }).join("");
      return '<div class="q"><div class="qtext"><span class="n">' + q.id + '.</span><span>' + esc(q.question) + '</span></div>' +
        '<div class="opts">' + opts + '</div>' +
        '<div style="padding-left:34px;margin-top:5px;font-size:12px;color:var(--ink-3)">' +
        '（Unit ' + q.unit + ' · Passage ' + q.passage + '　' + esc(q.passageTitle) + '）</div></div>';
    }).join("");
    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Select the best choice for each of the following questions or unfinished statements based on your understanding of the passages in the textbook.</div>' +
      qs;
  }

  /* --- 3. summary 完形 --- */
  function clozeBlankEl(k) {
    var v = state.answers.cloze[k] || "";
    return '<span class="blank' + (v ? " filled" : " empty") + '" data-blank="' + k + '" data-role="cloze"' +
      ' data-ph="' + k + '">' + esc(v) + '</span>';
  }

  function secCloze() {
    var sec = SECTIONS[2];
    var c = D.cloze || {};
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
      '<div style="font-size:12.5px;color:var(--ink-3);margin-bottom:10px">课文来源：Unit ' + (c.unit || 1) + ' · ' + esc(c.passageTitle || "") + '</div>' +
      '<div class="cloze-text">' + parts + '</div>' +
      '<div class="bank"><div class="bank-title">Word Bank <span class="hint">（点字母选中，再点空格填入；也可直接拖拽）</span></div>' +
      '<div class="words">' + bank + '</div></div>';
  }

  /* --- 4. 选词填空 --- */
  function secBankFill() {
    var sec = SECTIONS[3];
    var items = (D.bankFill.items || []).map(function (it) {
      var cur = state.answers.bankFill[it.id] || "";
      var pieces = String(it.sentence).split(/_{3,}/).map(esc);
      var inner = pieces.length > 1
        ? pieces[0] + '<span class="blank' + (cur ? " filled" : " empty") + '" data-blank="' + it.id + '" data-role="bankFill" data-ph="—">' + esc(cur) + '</span>' + pieces.slice(1).join("")
        : esc(it.sentence);
      return '<div class="srow"><span class="n">' + it.id + '.</span><div class="content">' +
        '<div class="sentence">' + inner + '</div>' +
        (it.def ? '<div class="def">' + esc(it.def) + '</div>' : "") +
        '</div></div>';
    }).join("");

    var bank = (D.bankFill.bank || []).map(function (b) {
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

  /* --- 5. 词形填空 --- */
  function secWordForm() {
    var sec = SECTIONS[4];
    var items = (D.wordForm.items || []).map(function (it) {
      var v = state.answers.wordForm[it.id] || "";
      var pieces = String(it.sentence).split(/_{3,}/).map(esc);
      var inner = pieces.length > 1
        ? pieces[0] + '<input class="inp" data-act="typed" data-role="wordForm" data-q="' + it.id + '" value="' + esc(v) + '" placeholder="改写词形" autocomplete="off" spellcheck="false">' + pieces.slice(1).join("")
        : esc(it.sentence);
      return '<div class="srow"><span class="n">' + it.id + '.</span><div class="content">' +
        '<div class="sentence">' + inner + '</div></div></div>';
    }).join("");

    var bank = (D.wordForm.bank || []).map(function (b) {
      return '<div class="chip" data-act="hint" data-role="wordForm" data-letter="' + esc(b.letter) + '">' +
        '<span class="k">' + esc(b.letter) + ')</span><span class="w">' + esc(b.word) + '</span></div>';
    }).join("");

    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Choose a word from the bank to complete each of the following sentences. ' +
      '<em>Change the word form when necessary.</em> Each word can be used <em>Only Once</em>.（注意时态、单复数、比较级与词性转换）</div>' +
      '<div class="row-list">' + items + '</div>' +
      '<div class="bank"><div class="bank-title">Word Bank <span class="hint">（原形词，共 ' + (D.wordForm.bank || []).length + ' 个，每个最多用一次）</span></div>' +
      '<div class="words">' + bank + '</div></div>';
  }

  /* --- 6. 根据词意填空 --- */
  function secMeaning() {
    var sec = SECTIONS[5];
    var items = (D.meaningFill.items || []).map(function (it) {
      var v = state.answers.meaningFill[it.id] || "";
      var s = String(it.sentence);
      // 把 "p______" 整体换成一个输入框，占位符保留首字母提示（作答须连同首字母一起拼写）
      var inner = esc(s).replace(/\b([a-zA-Z])_{3,}/g, function (_, ch) {
        return '<input class="inp" data-act="typed" data-role="meaningFill" data-q="' + it.id + '" value="' + esc(v) +
          '" placeholder="' + ch + '______" autocomplete="off" spellcheck="false" style="width:158px">';
      });
      return '<div class="srow"><span class="n">' + it.id + '.</span><div class="content">' +
        '<div class="sentence">' + inner + '</div></div></div>';
    }).join("");

    return secHeader(sec) +
      '<div class="directions"><em>Directions:</em> Fill in each blank with the appropriate form of a word you have learned from the textbook. ' +
      'The first letter of the word and its meaning are given.（首字母已给出，作答时须把首字母一并写出，填完整单词）</div>' +
      '<div class="row-list">' + items + '</div>';
  }

  /* --- 7. 汉译英 --- */
  function secTrans() {
    var sec = SECTIONS[6];
    var t = D.translation || {};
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
    var sec = SECTIONS[state.section];
    var body;
    switch (sec.id) {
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
      '<span class="pos">第 ' + sec.no + ' / 7 部分</span>' +
      '<div class="spacer"></div>' +
      (state.section === SECTIONS.length - 1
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
    var scrollY = window.scrollY;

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

    // result
    renderResult(root);
    $("#btn-submit").classList.add("hidden");
    $("#btn-pause").classList.add("hidden");
    $("#timer").classList.add("hidden");
  }

  /* ------------------------------------------------------------------ *
   *  渲染：成绩单 + 逐题复盘
   * ------------------------------------------------------------------ */
  function renderResult(root) {
    var res = gradeAll();
    var pct = Math.round(res.total / res.max * 100);
    var pass = res.total >= 60;
    var usedMin = Math.max(1, Math.round((state.usedMs || 0) / 60000));
    var R = 52, C = 2 * Math.PI * R;
    var dash = C * Math.min(1, res.total / res.max);

    var rows = res.sections.map(function (s) {
      var def = SECTIONS.filter(function (x) { return x.id === s.id; })[0];
      var ratio = s.max ? s.got / s.max : 0;
      return '<tr' + (ratio < 0.6 ? ' class="weak"' : '') + '>' +
        '<td>' + def.no + '. ' + esc(def.name) + (s.self ? '<span style="font-size:11px;color:var(--warn)">（自评）</span>' : '') + '</td>' +
        '<td class="n">' + (s.right >= 0 ? s.right + ' / ' + s.count : '—') + '</td>' +
        '<td class="n"><b>' + s.got + '</b> / ' + s.max + '</td>' +
        '<td style="width:130px"><div class="bar"><i style="width:' + Math.round(ratio * 100) + '%"></i></div></td>' +
        '</tr>';
    }).join("");

    var reviewHtml = SECTIONS.map(function (sec) {
      return '<div class="card" id="rev-' + sec.id + '">' + '<div class="sec-head"><div class="no">' + sec.no + '</div>' +
        '<div><h2>' + esc(sec.name) + ' · 解析</h2><div class="meta">共 ' + sec.count + ' 题 / 满分 ' + sec.pts + ' 分</div></div></div>' +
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
      '</svg><div class="val">' + res.total + '<small>/100</small></div></div>' +
      '<div><div class="grade ' + (pass ? "pass" : "fail") + '">' + (pass ? "通过" : "未通过") + '　（' + pct + ' 分）</div>' +
      '<div class="summary">答题用时 ' + usedMin + ' 分钟　·　长篇阅读套卷：' + esc(D.longReading.sets[state.setKey].label) +
      '<br>及格线 60 分。红色提示为该板块得分率低于 60%。</div></div>' +
      '<div class="spacer" style="flex:1"></div>' +
      '<button class="btn" data-act="restart">重新开始</button>' +
      '<button class="btn" data-act="print">打印 / 导出 PDF</button>' +
      '</div>' +
      '<table class="score"><thead><tr><th>板块</th><th class="n">正确</th><th class="n">得分</th><th>得分率</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<div style="margin-top:18px;padding:13px 16px;background:#f8f9fc;border-radius:9px;font-size:13px;color:var(--ink-2);line-height:1.8">' +
      '<b>汉译英自评</b>：下方「段落汉译英」解析中给出了参考译文与参考答案词，请按内容完整、语法正确、表达地道自行打分（0–15 分）。' +
      '当前计入总分：<b id="self-score-view">' + (state.selfScore == null ? "未评分（按 0 分计）" : state.selfScore + " 分") + '</b>' +
      '</div>' +
      '</div>' +
      reviewHtml +
      '</div></div>';

    root.innerHTML = html;
  }

  function badge(ok, self) {
    if (self) return '<span class="badge self">自评</span>';
    return ok ? '<span class="badge ok">正确</span>' : '<span class="badge no">错误</span>';
  }

  function reviewSection(sec) {
    var res = gradeAll();
    var det = res.details[sec.id];
    var s = D.longReading.sets[state.setKey];

    if (sec.id === "match") {
      var ans = s.answers || {};
      return (s.statements || []).map(function (st, i) {
        var d = det[i];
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
      return (D.reading || []).map(function (q, i) {
        var d = det[i];
        var opts = ["A", "B", "C", "D"].map(function (k) {
          var cls = "";
          if (k === d.right) cls = " color:var(--ok);font-weight:700";
          else if (k === d.mine && !d.ok) cls = " color:var(--bad);text-decoration:line-through";
          return '<div style="' + cls + '">' + k + ') ' + esc(q.options[k] || "") + '</div>';
        }).join("");
        return '<div class="review-q"><div class="head"><span class="n">' + q.id + '.</span>' +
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
      var c = D.cloze;
      var textHtml = String(c.text).split(/(__\d+__)/g).map(function (seg) {
        var m = seg.match(/^__(\d+)__$/);
        if (!m) return esc(seg);
        var d = det.filter(function (x) { return x.k === m[1]; })[0] || {};
        var word = ((c.bank || []).filter(function (b) { return b.letter === d.right; })[0] || {}).word || "";
        return '<span class="blank ' + (d.ok ? "correct" : "wrong") + '">' + esc(d.right) + '</span>' +
          '<span style="font-size:11px;color:var(--ink-3)">' + esc(word) + '</span>';
      }).join("");
      var expList = det.map(function (d) {
        return '<div style="font-size:13px;color:var(--ink-2);margin:3px 0"><b>' + d.k + ')</b> ' +
          (c.answers[d.k]) + " — " + esc((c.explain && c.explain[d.k]) || "") + '</div>';
      }).join("");
      return '<div class="cloze-text" style="font-size:14.5px;line-height:2.4">' + textHtml + '</div>' +
        '<div class="explain" style="margin-left:0;margin-top:12px"><b>逐空解析：</b></div>' + expList;
    }

    if (sec.id === "bankFill") {
      return (D.bankFill.items || []).map(function (it, i) {
        var d = det[i];
        var pieces = String(it.sentence).split(/_{3,}/).map(esc);
        var filled = pieces.length > 1
          ? pieces[0] + '<b class="' + (d.ok ? "" : "") + '" style="color:' + (d.ok ? "var(--ok)" : "var(--bad)") +
            ';font-family:var(--mono)">' + esc(d.mine || "____") + '</b>' + pieces.slice(1).join("")
          : esc(it.sentence);
        return '<div class="review-q"><div class="head"><span class="n">' + it.id + '.</span>' +
          '<span style="flex:1;font-family:var(--serif-en)">' + filled + '</span>' + badge(d.ok) + '</div>' +
          (it.def ? '<div class="explain" style="margin-left:35px;color:var(--ink-3);font-style:italic">' + esc(it.def) + '</div>' : "") +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + (d.mine ? d.mine.toUpperCase() : "未答") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + d.right + ')</b></span>' +
          '<span>' + esc(it.answerWord || it.answer) + '</span></div>' +
          (it.explain ? '<div class="explain">' + esc(it.explain) + '</div>' : "") +
          '</div>';
      }).join("");
    }

    if (sec.id === "wordForm") {
      return (D.wordForm.items || []).map(function (it, i) {
        var d = det[i];
        return '<div class="review-q"><div class="head"><span class="n">' + it.id + '.</span>' +
          '<span style="flex:1;font-family:var(--serif-en)">' + esc(it.sentence) + '</span>' + badge(d.ok) + '</div>' +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + esc(d.mine || "未答") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + esc(it.answer) + '</b></span>' +
          '<span>原形：' + esc(it.hint) + '</span></div>' +
          (it.explain ? '<div class="explain">' + esc(it.explain) + '</div>' : "") +
          '</div>';
      }).join("");
    }

    if (sec.id === "meaningFill") {
      return (D.meaningFill.items || []).map(function (it, i) {
        var d = det[i];
        return '<div class="review-q"><div class="head"><span class="n">' + it.id + '.</span>' +
          '<span style="flex:1;font-family:var(--serif-en)">' + esc(it.sentence) + '</span>' + badge(d.ok) + '</div>' +
          '<div class="ansrow"><span>你的答案：<b class="' + (d.ok ? "ok" : "no") + '">' + esc(d.mine || "未答") + '</b></span>' +
          '<span>正确答案：<b class="ok">' + esc(it.answer) + '</b></span></div>' +
          (it.explain ? '<div class="explain">' + esc(it.explain) + '</div>' : "") +
          '</div>';
      }).join("");
    }

    // translation
    var t = D.translation || {};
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

  var selectedChip = null; // {letter, role}

  function assign(role, qid, letter) {
    if (role === "match") state.answers.match[qid] = letter;
    else if (role === "cloze") state.answers.cloze[qid] = letter;
    else if (role === "bankFill") state.answers.bankFill[qid] = letter;
    save();
  }

  function onPick(role, qid, letter) {
    var cur = role === "match" ? state.answers.match[qid]
      : role === "cloze" ? state.answers.cloze[qid]
      : state.answers.bankFill[qid];
    // 再次点同一个字母 = 取消
    assign(role, qid, cur === letter ? "" : letter);
    rerenderMain();
  }

  function onChip(role, letter) {
    if (selectedChip && selectedChip.role === role && selectedChip.letter === letter) {
      selectedChip = null;
    } else {
      selectedChip = { role: role, letter: letter };
    }
    // 高亮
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
    var cur = role === "match" ? state.answers.match[qid]
      : role === "cloze" ? state.answers.cloze[qid]
      : state.answers.bankFill[qid];
    if (cur) { assign(role, qid, ""); rerenderMain(); }          // 点已有答案 = 清空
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
    var fresh = renderSide();
    side.replaceWith(fresh);
    window.scrollTo(0, y);
  }

  function goSection(i) {
    if (i < 0 || i >= SECTIONS.length) return;
    state.section = i;
    save();
    render();
  }

  function beginExam() {
    var setKey = ($("#sel-set") || {}).value || state.setKey;
    var dur = parseInt(($("#inp-dur") || {}).value, 10);
    var timerOn = ($("#sel-timer") || {}).value !== "0";
    if (!(dur >= 5 && dur <= 300)) dur = 90;
    state = blankState();
    state.setKey = setKey;
    state.duration = dur;
    state.timerOn = timerOn;
    state.phase = "exam";
    state.section = 0;
    state.startedAt = Date.now();
    state.lastTick = Date.now();
    state.remaining = dur * 60000;
    state.endsAt = state.startedAt + dur * 60000;
    save();
    render();
    startTimerLoop();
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
    // 翻译默认自评分
    var kh = keywordHint(state.answers.translation || "");
    if (state.selfScore == null && kh.total) {
      state.selfScore = Math.round(15 * kh.hit.length / kh.total);
    }
    save();
    render();
    window.scrollTo(0, 0);
    toast(auto ? "考试时间已到，自动交卷" : "已交卷");
  }

  /* --- 事件委托 --- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    var act = t.dataset.act;

    if (act === "go") { goSection(parseInt(t.dataset.sec, 10)); return; }
    if (act === "prev") { goSection(state.section - 1); return; }
    if (act === "next") { goSection(state.section + 1); return; }
    if (act === "begin") { beginExam(); return; }
    if (act === "resume") {
      var saved = load();
      if (saved && saved.phase === "exam") resumeExam(saved);
      return;
    }
    if (act === "discard") { clearSaved(); render(); toast("已清除本地作答记录"); return; }
    if (act === "pick") { onPick(t.dataset.role, t.dataset.q, t.dataset.letter); return; }
    if (act === "opt") {
      state.answers.reading[t.dataset.q] = t.dataset.k;
      save();
      rerenderMain();
      return;
    }
    if (act === "chip") { onChip(t.dataset.role, t.dataset.letter); return; }
    if (act === "hint") {
      var inp = $('.inp[data-role="' + t.dataset.role + '"]:placeholder-shown') || $(".inp");
      if (inp) { inp.focus(); }
      toast("原形词：" + t.querySelector(".w").textContent);
      return;
    }
    if (act === "blank") { onBlank(t.dataset.role, t.dataset.blank); return; }
    if (act === "submit") { confirmSubmit(); return; }
    if (act === "restart") {
      clearSaved(); state = blankState(); render(); stopTimerLoop(); return;
    }
    if (act === "print") { window.print(); return; }
    if (act === "confirm-self") {
      var r = $("#self-range");
      if (r) { state.selfScore = parseInt(r.value, 10); save(); }
      toast("已记录自评分：" + state.selfScore + " 分");
      render();
      return;
    }
    if (act === "pause") {
      // 暂停 = 停止倒计时（记录已经过去的时间）
      if (!state.timerOn) return;
      if (state.paused) {
        state.lastTick = Date.now();
        state.paused = false;
        t.textContent = "暂停";
        startTimerLoop();
      } else {
        state.remaining = state.remaining - (Date.now() - state.lastTick);
        state.paused = true;
        t.textContent = "继续";
        stopTimerLoop();
        toast("已暂停计时");
      }
      save();
      return;
    }
  });

  // 空格按键
  document.addEventListener("mousedown", function (e) {
    var b = e.target.closest(".blank");
    if (b && !selectedChip) { /* 交给 click 处理 */ }
  });

  // 拖拽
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
    var data = e.dataTransfer.getData("text/plain") || "";
    var parts = data.split("|");
    if (parts.length === 2 && parts[1] === b.dataset.role) {
      assign(b.dataset.role, b.dataset.blank, parts[0]);
      selectedChip = null;
      rerenderMain();
    }
  });

  // 输入类
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.act === "typed") {
      var role = t.dataset.role, q = t.dataset.q;
      state.answers[role][q] = t.value;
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
      return;
    }
    if (t.id === "inp-dur") return;
  });

  var saveTimer = null;
  function saveDebounced() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  }

  // 空白页点击
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { selectedChip = null; $$(".chip.sel").forEach(function (c) { c.classList.remove("sel"); }); }
  });

  /* --- 交卷确认 --- */
  function confirmSubmit() {
    var res = gradeAll();
    var unanswered = 0;
    SECTIONS.forEach(function (sec) { var p = sectionProgress(sec); unanswered += (p.total - p.done); });
    var html = '<div class="mask" id="mask"><div class="modal">' +
      '<h3>确认交卷？</h3><p>仍有 <b style="color:var(--bad)">' + unanswered + '</b> 道题未作答。' +
      (state.timerOn ? '交卷后无法再修改答案（考试系统如此，本模拟同样不可撤回）。' : '交卷后将进入批改与解析页面。') +
      '建议先检查一遍再提交。</p>' +
      '<div class="acts"><button class="btn" data-act="close-modal">继续作答</button>' +
      '<button class="btn primary" data-act="really-submit">确认交卷</button></div></div></div>';
    var host = $("#modal-host");
    host.innerHTML = html;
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
    // 顶栏按钮
    $("#btn-submit").addEventListener("click", function () {
      if (state.phase === "exam") confirmSubmit();
    });
    $("#btn-pause").addEventListener("click", function () {
      var fake = $("#btn-pause");
      if (state.phase !== "exam" || !state.timerOn) return;
      if (state.paused) {
        state.lastTick = Date.now(); state.paused = false; fake.textContent = "暂停"; startTimerLoop();
      } else {
        state.remaining = state.remaining - (Date.now() - state.lastTick);
        state.paused = true; fake.textContent = "继续"; stopTimerLoop(); toast("已暂停计时");
      }
      save();
    });
    render();

    // 恢复提示：若上次是考试中且未结束
    var saved = load();
    if (saved && saved.phase === "exam") {
      toast("检测到未交卷的作答记录，可在开始页选择「继续上次考试」");
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

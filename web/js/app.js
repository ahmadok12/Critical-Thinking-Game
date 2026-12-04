/* Critical Thinking Simulation — desktop web prototype.
   Content lives in data/*.json. This file is the game engine and screens. */
(function () {
  "use strict";
  const { esc, md } = window.CaseFile;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const KEY = "ctg-desktop-v1";
  const LETTERS = "ABCDEFGH";

  const STAGES = [
    { id: "onboarding", label: "Profile" },
    { id: "videos", label: "Briefing" },
    { id: "case", label: "Case file" },
    { id: "pre", label: "Pre-simulation" },
    { id: "preResults", label: "Solution" },
    { id: "post", label: "Post-simulation" },
    { id: "postResults", label: "Debrief" },
  ];

  const D = {}; // loaded data
  let st = null; // game state
  let caseRender = null; // rendered case file
  let keyHandler = null;
  const scrollMemo = {};

  /* ---------- state ---------- */
  function fresh() {
    return {
      v: 1,
      stage: "intro",
      reached: -1,
      ob: { idx: 0, picks: {} },
      videos: { watched: {} },
      caseTab: "brief",
      pane: "split",
      pre: { idx: 0, deals: {}, picks: {}, notes: {}, locked: false },
      post: { idx: 0, deals: {}, picks: {}, notes: {}, locked: false },
      prefs: { sound: false, reduce: window.matchMedia("(prefers-reduced-motion: reduce)").matches },
    };
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && s.v === 1) return s;
    } catch (e) {}
    return null;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
  }
  function go(stage) {
    st.stage = stage;
    const i = STAGES.findIndex((s) => s.id === stage);
    if (i > st.reached) st.reached = i;
    save();
    render();
  }

  /* ---------- helpers ---------- */
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function dealFor(q) {
    const cfg = D.config.deal;
    const pool = q.options.map((o) => o.id);
    const lo = Math.min(cfg.minCards, pool.length), hi = Math.min(cfg.maxCards, pool.length);
    const n = lo + Math.floor(Math.random() * (hi - lo + 1));
    const others = shuffle(pool.filter((id) => id !== q.answer));
    const includeAnswer = !cfg.wildCard || Math.random() < cfg.answerIncludedChance;
    const ids = includeAnswer && q.answer ? [q.answer, ...others.slice(0, n - 1)] : others.slice(0, n);
    return shuffle(ids);
  }
  function ensureDeal(round, q) {
    const R = st[round];
    if (!R.deals[q.id] && q.options.length >= 3) { R.deals[q.id] = dealFor(q); save(); }
    return R.deals[q.id] || [];
  }
  function isReflection(q) { return !q.options || q.options.length < 3; }
  function verdict(round, q) {
    const R = st[round];
    const pick = R.picks[q.id];
    const dealt = R.deals[q.id] || [];
    const answerDealt = dealt.includes(q.answer);
    if (!pick) return { key: "none", label: "No card played", ok: false };
    if (answerDealt && pick === q.answer) return { key: "best", label: "Best answer", ok: true };
    if (!answerDealt && pick === "wild") return { key: "wild", label: "Right call: the best answer wasn't in your hand", ok: true };
    if (pick === "wild") return { key: "miss", label: "The best answer was in your hand", ok: false };
    if (!answerDealt) return { key: "miss", label: "None of your cards was the best answer", ok: false };
    return { key: "miss", label: "Not the best answer", ok: false };
  }
  function optText(q, id) {
    if (id === "wild") return D.config.deal.wildCardText;
    const o = q.options.find((x) => x.id === id);
    return o ? o.text : "";
  }
  function answerText(q) { return q.answerText || optText(q, q.answer); }
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2600);
  }
  function reduce() { return st && st.prefs.reduce; }

  /* soft card sound, off by default */
  let actx = null;
  function sfx(kind = "flip") {
    if (!st || !st.prefs.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const len = kind === "deal" ? 0.05 : 0.08;
      const buf = actx.createBuffer(1, actx.sampleRate * len, actx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      const src = actx.createBufferSource();
      const f = actx.createBiquadFilter();
      f.type = "bandpass"; f.frequency.value = kind === "deal" ? 2400 : 1600; f.Q.value = 0.8;
      const g = actx.createGain(); g.gain.value = 0.25;
      src.buffer = buf; src.connect(f); f.connect(g); g.connect(actx.destination); src.start();
    } catch (e) {}
  }

  /* fly an element from a previous screen rectangle to where it is now */
  function flyFrom(el, from) {
    if (!el || !from || reduce() || !el.animate) return;
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = from.width / to.width || 1;
    el.animate([{ transform: `translate(${dx}px,${dy}px) scale(${s}) rotate(-4deg)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
  }

  /* ---------- modal ---------- */
  function openModal(html, bind, cls = "") {
    const m = $("#modal");
    m.innerHTML = `<div class="modal-back" data-close></div><div class="modal-card ${cls}" role="dialog" aria-modal="true">${html}</div>`;
    m.hidden = false;
    $$("[data-close]", m).forEach((b) => b.addEventListener("click", closeModal));
    if (bind) bind(m);
    const f = $("button:not([data-close]), video, textarea", m) || $(".modal-card", m);
    if (f) f.focus();
  }
  function closeModal() {
    const m = $("#modal");
    const v = $("video", m);
    if (v) v.pause();
    m.hidden = true;
    m.innerHTML = "";
  }

  /* ---------- top bar ---------- */
  function renderTopbar() {
    const bar = $("#topbar");
    const show = st.stage !== "intro";
    bar.hidden = !show;
    if (!show) return;
    $("#brandTitle").textContent = D.config.title;
    $("#brandSub").textContent = D.config.brand;
    const cur = STAGES.findIndex((s) => s.id === st.stage);
    $("#stepper").innerHTML = STAGES.map((s, i) => {
      const state = i === cur ? "current" : i <= st.reached ? "done" : "todo";
      const can = i <= st.reached && i !== cur && canRevisit(s.id);
      return `<button class="step ${state}" data-stage="${s.id}" ${can ? "" : "disabled"} ${i === cur ? 'aria-current="step"' : ""}><span class="step-n">${i + 1}</span><span class="step-l">${s.label}</span></button>`;
    }).join("");
    $$("#stepper .step").forEach((b) => b.addEventListener("click", () => go(b.dataset.stage)));
    const caseBtn = $("#btnCase");
    caseBtn.hidden = !["pre", "post", "preResults", "postResults"].includes(st.stage);
    caseBtn.classList.toggle("on", st.pane !== "closed");
    $("#btnSound").setAttribute("aria-pressed", st.prefs.sound);
    $("#btnMotion").setAttribute("aria-pressed", st.prefs.reduce);
  }
  function canRevisit(id) {
    // Once a round is locked you can review its solution but not replay it.
    if (id === "pre" && st.pre.locked) return false;
    if (id === "post" && st.post.locked) return false;
    if (id === "onboarding" && st.pre.locked) return false;
    return true;
  }

  /* ---------- case pane ---------- */
  function caseTabs(withSolution) {
    const tabs = caseRender.sections.map((s) => ({ id: s.id, tab: s.tab }));
    if (withSolution) tabs.unshift({ id: "solution", tab: "Solution", special: true });
    return tabs;
  }
  function solutionHtml() {
    const d = D.debrief;
    const obs = d.observations.map((o, i) => `<li><span class="st-n">${String(i + 1).padStart(2, "0")}</span><div><b>${esc(o.title)}</b><p>${esc(o.text)}</p>${o.see ? `<button class="chip" data-goto="${esc(o.see)}">See ${esc((caseRender.sections.find((s) => s.id === o.see) || {}).tab || o.see)} tab</button>` : ""}</div></li>`).join("");
    return `<article class="paper solution"><header class="paper-head"><span class="paper-card">Case solution</span><h2>${esc(d.title)}</h2></header>
      ${d.status === "draft" ? `<p class="draft-flag">${esc(d.draftNotice)}</p>` : ""}
      <p class="cf-lead">${esc(d.summary)}</p>
      <h3 class="cf-h">What the evidence shows</h3><ol class="cf-steps">${obs}</ol>
      <h3 class="cf-h">Assumptions to challenge</h3><ul class="cf-list">${d.assumptions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
      <aside class="cf-callout"><b>Problem statement</b><p>${esc(d.problemStatement)}</p></aside>
      <h3 class="cf-h">Information to request next</h3><ul class="cf-list">${d.furtherInformation.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></article>`;
  }
  function mountCasePane(host, opts = {}) {
    const withSolution = !!opts.solution;
    const tabs = caseTabs(withSolution);
    if (!tabs.find((t) => t.id === st.caseTab)) st.caseTab = tabs[0].id;
    host.innerHTML = `
      <div class="cp-rail" title="Open the case file (C)"><span>Case file</span></div>
      <div class="cp-head">
        <div class="cp-title"><span class="cp-eyebrow">Case file</span><b>${esc(D.case.company)}</b></div>
        <div class="cp-actions">
          ${opts.reading ? "" : `<button class="ghost sm" data-act="wide" title="Read full screen"><span class="i-expand"></span><span class="lbl">Full screen</span></button><button class="ghost sm" data-act="close" title="Hide the case file (C)"><span class="i-collapse"></span><span class="lbl">Hide</span></button>`}
        </div>
      </div>
      <nav class="cp-tabs" role="tablist">${tabs.map((t) => `<button role="tab" class="cp-tab ${t.special ? "special" : ""}" data-tab="${t.id}">${esc(t.tab)}</button>`).join("")}</nav>
      <div class="cp-body" tabindex="0"></div>`;
    const body = $(".cp-body", host);
    function show(id, keepScroll) {
      const prev = st.caseTab;
      if (prev) scrollMemo[prev] = body.scrollTop;
      st.caseTab = id;
      save();
      $$(".cp-tab", host).forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === id));
      body.innerHTML = id === "solution" ? solutionHtml() : caseRender.sections.find((s) => s.id === id).html;
      body.scrollTop = keepScroll ? scrollMemo[id] || 0 : 0;
      $$("[data-goto]", body).forEach((b) => b.addEventListener("click", () => show(b.dataset.goto)));
      const tabBtn = $(`.cp-tab[data-tab="${id}"]`, host);
      if (tabBtn) {
        const bar = tabBtn.parentElement;
        if (tabBtn.offsetLeft < bar.scrollLeft) bar.scrollLeft = tabBtn.offsetLeft - 12;
        else if (tabBtn.offsetLeft + tabBtn.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = tabBtn.offsetLeft + tabBtn.offsetWidth - bar.clientWidth + 12;
      }
    }
    $$(".cp-tab", host).forEach((b) => b.addEventListener("click", () => show(b.dataset.tab, true)));
    $$("[data-act]", host).forEach((b) => b.addEventListener("click", () => setPane(b.dataset.act === "wide" ? (st.pane === "wide" ? "split" : "wide") : "closed")));
    $(".cp-rail", host).addEventListener("click", () => setPane("split"));
    show(st.caseTab, true);
    host._show = show;
  }
  function setPane(mode) {
    st.pane = mode;
    save();
    const layout = $(".play");
    if (layout) {
      layout.dataset.pane = mode;
      const w = $('.cp-actions [data-act="wide"] .lbl');
      if (w) w.textContent = mode === "wide" ? "Back to table" : "Full screen";
    }
    renderTopbar();
  }

  /* ---------- screens ---------- */
  function render() {
    keyHandler = null;
    closeModal();
    renderTopbar();
    const stage = $("#stage");
    stage.className = "stage stage-" + st.stage;
    document.documentElement.classList.toggle("reduce-motion", !!st.prefs.reduce);
    ({
      intro: screenIntro,
      onboarding: screenOnboarding,
      videos: screenVideos,
      case: screenCase,
      pre: () => screenRound("pre"),
      preResults: () => screenResults("pre"),
      post: () => screenRound("post"),
      postResults: () => screenResults("post"),
    }[st.stage] || screenIntro)(stage);
    stage.scrollTop = 0;
  }

  /* Preloader + title */
  function preloaderMarkup() {
    const backs = Array.from({ length: 5 }, (_, i) => `<div class="pl-card" style="--i:${i}"><div class="card-back"></div></div>`).join("");
    return `<section class="felt intro">
      <div class="pl-deck" aria-hidden="true">${backs}</div>
      <div class="intro-copy">
        <p class="eyebrow light" id="plBrand">Yaramaika · Fintellect</p>
        <h1 id="plTitle">Critical Thinking Simulation</h1>
        <p class="tagline" id="plTag">Loading the case file…</p>
        <div class="pl-bar"><i id="plBar"></i></div>
        <div class="intro-actions" id="plActions"></div>
      </div>
    </section>`;
  }
  function screenIntro(stage) {
    if (!$(".intro", stage)) stage.innerHTML = preloaderMarkup();
    const c = D.config.preloader;
    $("#plBrand").textContent = D.config.brand;
    $("#plTitle").textContent = c.headline;
    $("#plTag").textContent = c.tagline;
    $("#plBar").style.width = "100%";
    const saved = st.reached >= 0;
    $("#plActions").innerHTML = saved
      ? `<button class="btn gold lg" id="plGo">Continue where you left off</button><button class="btn ghost-light" id="plNew">Start again</button>`
      : `<button class="btn gold lg" id="plGo">Begin</button>`;
    $("#plGo").addEventListener("click", () => { sfx("deal"); go(saved ? STAGES[Math.max(0, Math.min(st.reached, STAGES.length - 1))].id : "onboarding"); });
    if (saved) $("#plNew").addEventListener("click", restart);
    $("#plGo").focus();
  }

  /* Shared card-table play area */
  function handMarkup(cards, opts) {
    const n = cards.length;
    const mid = (n - 1) / 2;
    return cards.map((c, i) => {
      const off = i - mid;
      const rot = off * (opts.spread || 5);
      const dy = Math.abs(off) * Math.abs(off) * 3;
      const played = opts.picked === c.id;
      return `<button class="pcard hand-card ${c.wild ? "wild" : ""} ${played ? "played" : ""}" data-id="${esc(c.id)}" style="--i:${i};--rot:${rot}deg;--dy:${dy}px" aria-pressed="${played}" aria-label="Card ${c.label}: ${esc(c.text)}">
        <span class="pc-inner"><span class="face front">
          <span class="pc-corner">${esc(c.label)}</span>
          ${c.wild ? `<span class="pc-kicker">Wild card</span>` : ""}
          <span class="pc-text">${esc(c.text)}</span>
          <span class="pc-corner br">${esc(c.label)}</span>
        </span><span class="face back"><span class="card-back ${opts.deck || ""}"></span></span></span>
      </button>`;
    }).join("");
  }
  function slotMarkup(card, label) {
    if (!card) return `<div class="slot empty"><span>${esc(label || "Play a card here")}</span></div>`;
    return `<div class="slot filled"><button class="pcard slot-card ${card.wild ? "wild" : ""}" data-id="${esc(card.id)}" title="Take this card back">
      <span class="pc-inner"><span class="face front"><span class="pc-corner">${esc(card.label)}</span>${card.wild ? `<span class="pc-kicker">Wild card</span>` : ""}<span class="pc-text">${esc(card.text)}</span><span class="pc-corner br">${esc(card.label)}</span></span></span>
    </button><span class="slot-hint">Click to take back</span></div>`;
  }
  function bindHand(root, onPick) {
    $$(".hand-card", root).forEach((b) => b.addEventListener("click", () => onPick(b.dataset.id, b.getBoundingClientRect())));
    const sc = $(".slot-card", root);
    if (sc) sc.addEventListener("click", () => onPick(null));
  }

  /* 1. Onboarding */
  function screenOnboarding(stage) {
    const Q = D.onboarding.questions;
    const idx = Math.min(st.ob.idx, Q.length - 1);
    const q = Q[idx];
    const pick = st.ob.picks[q.id];
    const cards = q.options.map((o, i) => ({ id: o.id, text: o.text, label: LETTERS[i] }));
    const picked = cards.find((c) => c.id === pick);
    stage.innerHTML = `<section class="felt table-full onb">
      <div class="tbl-head">
        <div><p class="eyebrow light">${esc(D.onboarding.title)}</p><h1 class="tbl-title">Situation ${idx + 1} of ${Q.length}</h1></div>
        <div class="pips">${Q.map((x, i) => `<button class="pip ${st.ob.picks[x.id] ? "answered" : ""} ${i === idx ? "current" : ""}" data-i="${i}" aria-label="Situation ${i + 1}"></button>`).join("")}</div>
      </div>
      ${idx === 0 && !pick ? `<p class="tbl-intro">${esc(D.onboarding.intro)}</p>` : ""}
      <div class="tbl-mid">
        <article class="qcard deal-in" aria-live="polite">
          <span class="pc-corner">${idx + 1}</span>
          <p class="q-skill">${esc(q.skill)}</p>
          <h2 class="q-prompt">${esc(q.prompt)}</h2>
          <span class="pc-corner br">${idx + 1}</span>
        </article>
        ${slotMarkup(picked, "Play the card closest to what you'd do")}
      </div>
      <div class="hand" style="--n:${cards.length}">${handMarkup(cards, { picked: pick })}</div>
      <div class="tbl-foot">
        <button class="btn ghost-light" id="obBack" ${idx === 0 ? "disabled" : ""}>← Back</button>
        <span class="foot-hint">Click a card to play it · keys 1–${cards.length}</span>
        <button class="btn gold" id="obNext" ${pick ? "" : "disabled"}>${idx === Q.length - 1 ? "Finish profile" : "Next situation"} →</button>
      </div>
    </section>`;
    const pickCard = (id, from) => {
      st.ob.picks[q.id] = id === st.ob.picks[q.id] ? undefined : id;
      if (!id) delete st.ob.picks[q.id];
      save();
      sfx();
      screenOnboarding(stage);
      if (id && from) flyFrom($(".slot-card", stage), from);
      $(".qcard", stage).classList.remove("deal-in");
      $$(".hand-card", stage).forEach((c) => c.classList.add("no-deal"));
    };
    bindHand(stage, pickCard);
    $$(".pip", stage).forEach((p) => p.addEventListener("click", () => { st.ob.idx = +p.dataset.i; save(); screenOnboarding(stage); }));
    $("#obBack").addEventListener("click", () => { st.ob.idx = idx - 1; save(); sfx("deal"); screenOnboarding(stage); });
    const next = () => {
      if (!st.ob.picks[q.id]) return;
      sfx("deal");
      if (idx < Q.length - 1) { st.ob.idx = idx + 1; save(); screenOnboarding(stage); }
      else profileSummary();
    };
    $("#obNext").addEventListener("click", next);
    keyHandler = (e) => {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= cards.length) { const c = cards[n - 1]; pickCard(c.id, $(`.hand-card[data-id="${c.id}"]`, stage)?.getBoundingClientRect()); }
      else if (e.key === "Enter" || e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft" && idx > 0) $("#obBack").click();
    };
  }
  function profileSummary() {
    const Q = D.onboarding.questions;
    const rows = Q.map((q) => `<li><span class="ps-skill">${esc(q.skill)}</span><span class="ps-pick">${esc((q.options.find((o) => o.id === st.ob.picks[q.id]) || {}).text || "–")}</span></li>`).join("");
    openModal(`<h2>Your thinking profile is set</h2><p class="muted">Here is the hand you played. We'll come back to these habits in the debrief.</p><ul class="profile-list">${rows}</ul>
      <div class="modal-actions"><button class="btn ghost" data-close>Review my answers</button><button class="btn primary" id="toVideos">Continue to the briefing →</button></div>`,
      (m) => $("#toVideos", m).addEventListener("click", () => go("videos")));
  }

  /* 2. Videos */
  function screenVideos(stage) {
    const V = D.config.videos;
    const watched = st.videos.watched;
    const count = V.items.filter((v) => watched[v.id]).length;
    const allowNext = !V.requireWatching || count === V.items.length;
    stage.innerHTML = `<section class="felt table-full videos">
      <div class="tbl-head"><div><p class="eyebrow light">Briefing</p><h1 class="tbl-title">${esc(V.title)}</h1></div><p class="tbl-count">${count} of ${V.items.length} watched</p></div>
      <p class="tbl-intro">${esc(V.intro)}</p>
      <div class="video-row">${V.items.map((v, i) => `
        <button class="vcard ${watched[v.id] ? "watched" : ""}" data-v="${i}" style="--i:${i}">
          <span class="v-thumb" ${v.poster ? `style="background-image:url('${esc(v.poster)}')"` : ""}><span class="v-play" aria-hidden="true"></span><span class="v-no">${i + 1}</span></span>
          <span class="v-body"><b>${esc(v.title)}</b><span>${esc(v.description)}</span></span>
          <span class="v-foot">${watched[v.id] ? "✓ Watched" : v.src ? esc(v.duration || "Play") : "Video coming soon"}</span>
        </button>`).join("")}</div>
      <div class="tbl-foot">
        <button class="btn ghost-light" id="vBack">← Profile</button>
        <span class="foot-hint">${allowNext ? "" : "Watch all five videos to continue"}</span>
        <button class="btn gold" id="vNext" ${allowNext ? "" : "disabled"}>Open the case file →</button>
      </div>
    </section>`;
    $$(".vcard", stage).forEach((b) => b.addEventListener("click", () => openVideo(+b.dataset.v)));
    $("#vBack").addEventListener("click", () => go("onboarding"));
    $("#vNext").addEventListener("click", () => go("case"));
  }
  function openVideo(i) {
    const V = D.config.videos.items;
    const v = V[i];
    const markWatched = () => { st.videos.watched[v.id] = true; save(); };
    const player = v.src
      ? `<video controls autoplay playsinline ${v.poster ? `poster="${esc(v.poster)}"` : ""} src="${esc(v.src)}"></video>`
      : `<div class="video-ph"><span class="v-play big" aria-hidden="true"></span><b>Video ${i + 1} is coming soon</b><span>Add the file to <code>videos/</code> and set its <code>src</code> in <code>data/config.json</code>.</span></div>`;
    openModal(`<div class="vm-head"><span class="eyebrow">Video ${i + 1} of ${V.length}</span><h2>${esc(v.title)}</h2><p class="muted">${esc(v.description)}</p></div>${player}
      <div class="modal-actions"><button class="btn ghost" data-close>Close</button>${i < V.length - 1 ? `<button class="btn primary" id="vmNext">${v.src ? "Next video →" : "Mark as watched & next →"}</button>` : `<button class="btn primary" id="vmDone">${v.src ? "Done" : "Mark as watched"}</button>`}</div>`,
      (m) => {
        const vid = $("video", m);
        if (vid) vid.addEventListener("ended", markWatched);
        const nx = $("#vmNext", m), dn = $("#vmDone", m);
        if (nx) nx.addEventListener("click", () => { markWatched(); render(); openVideo(i + 1); });
        if (dn) dn.addEventListener("click", () => { markWatched(); render(); });
      }, "wide");
  }

  /* 3. Case reading */
  function screenCase(stage) {
    const ci = D.config.caseIntro;
    stage.innerHTML = `<section class="reading">
      <div class="reading-intro"><div><p class="eyebrow">${esc(D.case.subtitle)}</p><h1>${esc(ci.title)}</h1><p>${esc(ci.text)}</p></div>
        <button class="btn primary lg" id="toPre">${st.pre.locked ? "See the solution →" : "Deal the pre-simulation cards →"}</button></div>
      <aside class="casepane reading-pane" id="casePane"></aside>
    </section>`;
    mountCasePane($("#casePane", stage), { reading: true });
    $("#toPre").addEventListener("click", () => go(st.pre.locked ? "preResults" : "pre"));
  }

  /* 4. Pre / post rounds */
  function roundData(round) { return round === "pre" ? D.pre : D.post; }
  function screenRound(round) {
    const stage = $("#stage");
    const RD = roundData(round);
    stage.innerHTML = `<section class="play" data-pane="${st.pane}" data-round="${round}">
      <aside class="casepane" id="casePane"></aside>
      <div class="felt table-area" id="tableArea"></div>
    </section>`;
    mountCasePane($("#casePane", stage));
    const wl = $('.cp-actions [data-act="wide"] .lbl');
    if (wl && st.pane === "wide") wl.textContent = "Back to table";
    renderTableArea(round, true);
    keyHandler = (e) => {
      if (e.target.matches("textarea, input")) return;
      const R = st[round];
      const q = RD.questions[R.idx];
      const n = parseInt(e.key, 10);
      const hand = $$("#tableArea .hand-card");
      if (n >= 1 && n <= hand.length) hand[n - 1].click();
      else if (e.key.toLowerCase() === "w") { const w = $("#tableArea .hand-card.wild"); if (w) w.click(); }
      else if (e.key === "ArrowRight" && R.idx < RD.questions.length - 1) move(round, 1);
      else if (e.key === "ArrowLeft" && R.idx > 0) move(round, -1);
      else if (e.key === "Backspace" && R.picks[q.id]) { e.preventDefault(); pick(round, q, null); }
    };
  }
  function move(round, d) {
    st[round].idx += d;
    save();
    sfx("deal");
    renderTableArea(round, true);
  }
  function pick(round, q, id, from) {
    const R = st[round];
    if (R.locked) return;
    if (!id || R.picks[q.id] === id) delete R.picks[q.id];
    else R.picks[q.id] = id;
    save();
    sfx();
    renderTableArea(round, false);
    if (id && from) flyFrom($("#tableArea .slot-card"), from);
  }
  function answeredCount(round) {
    const R = st[round], Q = roundData(round).questions;
    return Q.filter((q) => (isReflection(q) ? (R.notes[q.id] || "").trim() : R.picks[q.id])).length;
  }
  function renderTableArea(round, dealt) {
    const area = $("#tableArea");
    const RD = roundData(round);
    const R = st[round];
    const Q = RD.questions;
    R.idx = Math.max(0, Math.min(R.idx, Q.length - 1));
    const q = Q[R.idx];
    const reflect = isReflection(q);
    const deck = round === "post" ? "deck-post" : "";
    const done = answeredCount(round);
    let handHtml = "", slotHtml = "";
    let cards = [];
    if (!reflect) {
      const ids = ensureDeal(round, q);
      cards = ids.map((id, i) => ({ id, text: optText(q, id), label: LETTERS[i] }));
      if (D.config.deal.wildCard) cards.push({ id: "wild", text: D.config.deal.wildCardText, label: "W", wild: true });
      const p = cards.find((c) => c.id === R.picks[q.id]);
      handHtml = `<div class="hand" style="--n:${cards.length}">${handMarkup(cards, { picked: R.picks[q.id], deck, spread: 4 })}</div>`;
      slotHtml = slotMarkup(p, "Play your card here");
    } else {
      slotHtml = `<div class="slot note"><label class="note-card"><span class="pc-corner">✎</span><span class="note-l">Your answer</span><textarea id="noteBox" placeholder="Write the answer you would defend…">${esc(R.notes[q.id] || "")}</textarea></label></div>`;
      handHtml = `<p class="hand-empty">${esc(RD.note || "Write your answer on the note card.")}</p>`;
    }
    const pips = Q.map((x, i) => {
      const a = isReflection(x) ? (R.notes[x.id] || "").trim() : R.picks[x.id];
      return `<button class="pip ${a ? "answered" : ""} ${i === R.idx ? "current" : ""} ${deck}" data-i="${i}" title="Card ${i + 1}: ${esc(x.title)}"></button>`;
    }).join("");
    const all = done === Q.length;
    const canLock = round === "post" ? true : all;
    area.innerHTML = `
      <div class="tbl-head compact">
        <div><p class="eyebrow light">${esc(RD.title)} · ${round === "pre" ? "Round 1" : "Round 2"}</p><h1 class="tbl-title">Card ${R.idx + 1} of ${Q.length}</h1></div>
        <div class="pips small">${pips}</div>
      </div>
      <div class="tbl-mid">
        <article class="qcard round ${dealt ? "deal-in" : ""} ${deck}">
          <span class="pc-corner">Q${q.number}</span>
          <p class="q-skill">${esc(q.title)}</p>
          <div class="q-scroll"><div class="q-scenario">${window.CaseFile.renderBlocks(q.scenario)}</div>
          ${q.exhibits && q.exhibits.length ? `<div class="q-chips">${q.exhibits.map((x) => `<button class="chip" data-goto="${esc(x)}">See ${esc(x)}</button>`).join("")}</div>` : ""}</div>
          <p class="q-ask">${esc(q.question)}</p>
        </article>
        ${slotHtml}
      </div>
      ${handHtml}
      <div class="tbl-foot">
        <button class="btn ghost-light" id="rPrev" ${R.idx === 0 ? "disabled" : ""}>← Previous</button>
        <span class="foot-hint" title="Keys: 1–${cards.length} play a card, W plays the wild card, arrows move, C toggles the case file">${done} of ${Q.length} answered</span>
        ${R.idx < Q.length - 1 ? `<button class="btn ${all ? "ghost-light" : "gold"}" id="rNext">Next card →</button>` : ""}
        <button class="btn gold ${canLock ? "" : "locked"}" id="rLock" ${canLock ? "" : "disabled"} title="${canLock ? "" : "Answer every card first"}">Lock in your hand</button>
      </div>`;
    if (!dealt) $$(".hand-card", area).forEach((c) => c.classList.add("no-deal"));
    else sfx("deal");
    bindHand(area, (id, from) => pick(round, q, id, from));
    $$(".pip", area).forEach((p) => p.addEventListener("click", () => { R.idx = +p.dataset.i; save(); renderTableArea(round, true); }));
    $$("[data-goto]", area).forEach((b) => b.addEventListener("click", () => { setPane("split"); $("#casePane")._show(b.dataset.goto); }));
    $("#rPrev").addEventListener("click", () => move(round, -1));
    const nx = $("#rNext", area);
    if (nx) nx.addEventListener("click", () => move(round, 1));
    $("#rLock", area).addEventListener("click", () => confirmLock(round));
    const nb = $("#noteBox", area);
    if (nb) {
      nb.addEventListener("input", () => {
        const had = !!(R.notes[q.id] || "").trim();
        R.notes[q.id] = nb.value;
        save();
        if (had !== !!nb.value.trim()) {
          const pip = $(`.pip[data-i="${R.idx}"]`, area);
          if (pip) pip.classList.toggle("answered", !!nb.value.trim());
          $(".foot-hint", area).textContent = `${answeredCount(round)} of ${Q.length} answered`;
        }
      });
    }
  }
  function confirmLock(round) {
    const Q = roundData(round).questions;
    const missing = Q.length - answeredCount(round);
    openModal(`<h2>Lock in your hand?</h2>
      <p>${missing ? `${missing} card${missing > 1 ? "s are" : " is"} still unanswered. ` : "All cards are played. "}Once you lock in, your answers can't be changed and the ${round === "pre" ? "solution" : "answer cards"} will be revealed.</p>
      <div class="modal-actions"><button class="btn ghost" data-close>Keep reviewing</button><button class="btn primary" id="doLock">Lock in and reveal</button></div>`,
      (m) => $("#doLock", m).addEventListener("click", () => {
        st[round].locked = true;
        if (round === "pre") st.caseTab = "solution";
        go(round === "pre" ? "preResults" : "postResults");
      }));
  }

  /* 5. Results */
  function screenResults(round) {
    const stage = $("#stage");
    const RD = roundData(round);
    const Q = RD.questions;
    const R = st[round];
    if (!R.locked) return go(round);
    const scored = Q.filter((q) => !isReflection(q));
    const right = scored.filter((q) => verdict(round, q).ok).length;
    const cards = Q.map((q, i) => {
      const reflect = isReflection(q);
      const v = reflect ? null : verdict(round, q);
      const mine = reflect ? (R.notes[q.id] || "").trim() : optText(q, R.picks[q.id]);
      return `<button class="rcard ${reflect ? "reflect" : v.key}" data-i="${i}" style="--i:${i}">
        <span class="pc-inner"><span class="face back"><span class="card-back ${round === "post" ? "deck-post" : ""}"></span></span>
        <span class="face front">
          <span class="rc-top"><b>Q${q.number}</b><span>${esc(q.title)}</span></span>
          ${reflect ? "" : `<span class="rc-verdict">${esc(v.label)}</span>`}
          <span class="rc-mine"><em>Your ${reflect ? "answer" : "card"}</em>${esc(mine || "–")}</span>
          <span class="rc-ans"><em>Answer card</em>${esc(answerText(q))}</span>
        </span></span>
      </button>`;
    }).join("");
    const head = round === "pre"
      ? `<div class="score"><b>${right}</b><span>of ${scored.length}</span></div><div><p class="eyebrow light">Pre-simulation · Results</p><h1 class="tbl-title">Your hand, revealed</h1><p class="tbl-sub">The case solution is open on the left. Click any card to see the full question.</p></div>`
      : `<div><p class="eyebrow light">Post-simulation · Debrief</p><h1 class="tbl-title">Compare your reasoning</h1><p class="tbl-sub">Each card shows your answer next to the answer card. Click a card to see the full question.</p></div>`;
    stage.innerHTML = `<section class="play" data-pane="${st.pane}" data-round="${round}">
      <aside class="casepane" id="casePane"></aside>
      <div class="felt table-area results">
        <div class="tbl-head results-head">${head}</div>
        <div class="rgrid">${cards}</div>
        <div class="tbl-foot">
          ${round === "pre" ? `<span></span><span class="foot-hint">Ready for round 2?</span><button class="btn gold" id="toPost">Continue to the post-simulation →</button>`
            : `<button class="btn ghost-light" id="toPreRes">← Pre-simulation results</button><span class="foot-hint">That's the end of the simulation.</span><button class="btn gold" id="finish">Finish</button>`}
        </div>
      </div>
    </section>`;
    mountCasePane($("#casePane", stage), { solution: true });
    // flip the cards over, one after another
    const rc = $$(".rcard", stage);
    if (reduce()) rc.forEach((c) => c.classList.add("flipped"));
    else rc.forEach((c, i) => setTimeout(() => { c.classList.add("flipped"); if (i % 3 === 0) sfx(); }, 250 + i * 90));
    rc.forEach((c) => c.addEventListener("click", () => resultDetail(round, Q[+c.dataset.i])));
    const tp = $("#toPost"); if (tp) tp.addEventListener("click", () => go("post"));
    const tr = $("#toPreRes"); if (tr) tr.addEventListener("click", () => go("preResults"));
    const fin = $("#finish"); if (fin) fin.addEventListener("click", finishModal);
  }
  function resultDetail(round, q) {
    const R = st[round];
    const reflect = isReflection(q);
    let body = "";
    if (reflect) {
      body = `<div class="rd-cols"><div class="rd-box"><em>Your answer</em><p>${esc((R.notes[q.id] || "").trim() || "–")}</p></div><div class="rd-box ans"><em>Answer card</em><p>${esc(answerText(q))}</p></div></div>`;
    } else {
      const dealt = R.deals[q.id] || [];
      const v = verdict(round, q);
      const list = dealt.map((id, i) => `<li class="${id === q.answer ? "is-ans" : ""} ${R.picks[q.id] === id ? "is-pick" : ""}"><span class="rd-l">${LETTERS[i]}</span>${esc(optText(q, id))}${id === q.answer ? ' <b class="tag ok">Answer card</b>' : ""}${R.picks[q.id] === id ? ' <b class="tag">Your card</b>' : ""}</li>`).join("");
      const wild = D.config.deal.wildCard ? `<li class="${!dealt.includes(q.answer) ? "is-ans" : ""} ${R.picks[q.id] === "wild" ? "is-pick" : ""}"><span class="rd-l">W</span>${esc(D.config.deal.wildCardText)}${!dealt.includes(q.answer) ? ' <b class="tag ok">Right call</b>' : ""}${R.picks[q.id] === "wild" ? ' <b class="tag">Your card</b>' : ""}</li>` : "";
      body = `<p class="rd-verdict ${v.key}">${esc(v.label)}</p><ul class="rd-list">${list}${wild}</ul>${dealt.includes(q.answer) ? "" : `<div class="rd-box ans"><em>Answer card (not in your hand)</em><p>${esc(answerText(q))}</p></div>`}`;
    }
    openModal(`<span class="eyebrow">Q${q.number}</span><h2>${esc(q.title)}</h2><div class="q-scenario">${window.CaseFile.renderBlocks(q.scenario)}</div><p class="q-ask">${esc(q.question)}</p>${body}
      <div class="modal-actions"><button class="btn primary" data-close>Close</button></div>`, null, "wide");
  }
  function finishModal() {
    const pre = D.pre.questions;
    const right = pre.filter((q) => verdict("pre", q).ok).length;
    const posts = D.post.questions.length;
    const written = D.post.questions.filter((q) => (st.post.notes[q.id] || "").trim() || st.post.picks[q.id]).length;
    openModal(`<h2>Simulation complete</h2>
      <div class="fin-stats"><div><b>${right}/${pre.length}</b><span>Pre-simulation best answers</span></div><div><b>${written}/${posts}</b><span>Post-simulation answers given</span></div><div><b>${Object.keys(st.videos.watched).length}/${D.config.videos.items.length}</b><span>Briefing videos watched</span></div></div>
      <h3>Your thinking profile</h3><ul class="profile-list">${D.onboarding.questions.map((q) => `<li><span class="ps-skill">${esc(q.skill)}</span><span class="ps-pick">${esc((q.options.find((o) => o.id === st.ob.picks[q.id]) || {}).text || "–")}</span></li>`).join("")}</ul>
      <div class="modal-actions"><button class="btn ghost" data-close>Close</button><button class="btn primary" id="again">Start a new game</button></div>`,
      (m) => $("#again", m).addEventListener("click", () => { closeModal(); restart(true); }));
  }

  function restart(skipConfirm) {
    const doIt = () => {
      const prefs = st.prefs;
      st = fresh();
      st.prefs = prefs;
      save();
      go("onboarding");
    };
    if (skipConfirm === true) return doIt();
    openModal(`<h2>Start again?</h2><p>This clears your profile, answers and progress on this computer.</p><div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="doRestart">Start again</button></div>`,
      (m) => $("#doRestart", m).addEventListener("click", () => { closeModal(); doIt(); }));
  }

  /* ---------- global wiring ---------- */
  function wire() {
    $("#btnCase").addEventListener("click", () => setPane(st.pane === "closed" ? "split" : "closed"));
    $("#btnSound").addEventListener("click", () => { st.prefs.sound = !st.prefs.sound; save(); renderTopbar(); if (st.prefs.sound) sfx(); toast(st.prefs.sound ? "Card sounds on" : "Card sounds off"); });
    $("#btnMotion").addEventListener("click", () => { st.prefs.reduce = !st.prefs.reduce; save(); document.documentElement.classList.toggle("reduce-motion", st.prefs.reduce); renderTopbar(); toast(st.prefs.reduce ? "Animations reduced" : "Animations on"); });
    $("#btnRestart").addEventListener("click", () => restart());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#modal").hidden) return closeModal();
      if (!$("#modal").hidden || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === "c" && !e.target.matches("textarea, input") && $(".play")) {
        setPane(st.pane === "closed" ? "split" : "closed");
        return;
      }
      if (keyHandler) keyHandler(e);
    });
  }

  async function boot() {
    st = load() || fresh();
    document.documentElement.classList.toggle("reduce-motion", !!st.prefs.reduce);
    const stage = $("#stage");
    stage.innerHTML = preloaderMarkup();
    const files = { config: "data/config.json", onboarding: "data/onboarding.json", case: "data/case.json", pre: "data/pre-simulation.json", post: "data/post-simulation.json", debrief: "data/debrief.json" };
    const keys = Object.keys(files);
    let loaded = 0;
    const t0 = Date.now();
    try {
      await Promise.all(keys.map(async (k) => {
        const r = await fetch(files[k], { cache: "no-cache" });
        if (!r.ok) throw new Error(files[k] + " (" + r.status + ")");
        D[k] = await r.json();
        loaded++;
        const bar = $("#plBar"); if (bar) bar.style.width = (loaded / keys.length) * 100 + "%";
      }));
    } catch (err) {
      const local = location.protocol === "file:";
      $("#plTag").innerHTML = local
        ? "This game loads its content from the <code>data/</code> folder, which browsers block when a page is opened as a file. Run <code>python3 -m http.server</code> in the <code>web/</code> folder and open <code>http://localhost:8000</code>."
        : "Couldn't load " + esc(err.message) + ".";
      return;
    }
    caseRender = window.CaseFile.renderCase(D.case);
    document.title = D.config.title;
    wire();
    const wait = Math.max(0, (D.config.preloader.minimumMs || 0) - (Date.now() - t0));
    setTimeout(() => {
      // Always show the title screen first, so returning players can continue or restart.
      st.stage = "intro";
      render();
    }, reduce() ? 0 : wait);
  }
  boot();
})();
